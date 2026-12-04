from __future__ import annotations

import csv
import io
import json
import os
import re
from contextlib import contextmanager
from contextvars import ContextVar
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response, StreamingResponse
from openpyxl import Workbook, load_workbook
from pydantic import BaseModel, Field
from sqlalchemy import ForeignKey, Integer, String, Text, UniqueConstraint, create_engine, event, func, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker

DB_PATH = Path(os.getenv('ORDERLENS_DB', Path(__file__).resolve().parents[1] / 'data' / 'orderlens.db'))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
engine = create_engine(f'sqlite:///{DB_PATH}', connect_args={'check_same_thread': False})
@event.listens_for(engine, 'connect')
def foreign_keys(dbapi_connection, _):
    dbapi_connection.execute('PRAGMA foreign_keys=ON')
SessionLocal = sessionmaker(engine)
workspace_sessions = ContextVar("workspace_sessions", default=SessionLocal)

@contextmanager
def write_transaction():
    # Reserve the writer slot before reading balances or checking identities.
    # A concurrent request must see the previous committed result.
    with workspace_sessions.get().begin() as db:
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
        yield db

class Base(DeclarativeBase): pass

class Order(Base):
    __tablename__ = 'orders'
    __table_args__ = (UniqueConstraint('marketplace', 'store', 'external_id'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    marketplace: Mapped[str] = mapped_column(String(80), index=True)
    store: Mapped[str] = mapped_column(String(100), default='default')
    external_id: Mapped[str] = mapped_column(String(120), index=True)
    ordered_at: Mapped[str] = mapped_column(String(32), index=True)
    source_status: Mapped[str] = mapped_column(String(100), default='')
    status: Mapped[str] = mapped_column(String(30), default='UNKNOWN', index=True)
    fulfillment: Mapped[str] = mapped_column(String(30), default='NEW', index=True)
    currency: Mapped[str] = mapped_column(String(3), default='TRY')
    total_minor: Mapped[int] = mapped_column(Integer, default=0)
    customer_name: Mapped[str] = mapped_column(String(200), default='')
    shipping_address: Mapped[str] = mapped_column(Text, default='')
    shipping_deadline: Mapped[str] = mapped_column(String(32), default='')
    shipping_provider: Mapped[str] = mapped_column(String(100), default='')
    tracking_number: Mapped[str] = mapped_column(String(100), default='')
    notes: Mapped[str] = mapped_column(Text, default='')
    shipped_at: Mapped[str] = mapped_column(String(32), default='')
    items: Mapped[list[OrderItem]] = relationship(back_populates='order', cascade='all, delete-orphan')

class OrderItem(Base):
    __tablename__ = 'order_items'
    __table_args__ = (UniqueConstraint('order_id', 'external_item_id'),)
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey('orders.id'))
    external_item_id: Mapped[str] = mapped_column(String(120))
    sku: Mapped[str] = mapped_column(String(120), index=True)
    product_name: Mapped[str] = mapped_column(String(200), default='')
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price_minor: Mapped[int] = mapped_column(Integer)
    order: Mapped[Order] = relationship(back_populates='items')

class Inventory(Base):
    __tablename__ = 'inventory'
    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    product_name: Mapped[str] = mapped_column(String(200), default='')
    category: Mapped[str] = mapped_column(String(100), default='')
    location: Mapped[str] = mapped_column(String(100), default='')
    on_hand: Mapped[int] = mapped_column(Integer, default=0)
    reserved: Mapped[int] = mapped_column(Integer, default=0)
    minimum: Mapped[int] = mapped_column(Integer, default=0)
    archived: Mapped[bool] = mapped_column(default=False, server_default='0')

class Movement(Base):
    __tablename__ = 'stock_movements'
    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str] = mapped_column(String(120), index=True)
    kind: Mapped[str] = mapped_column(String(40))
    quantity: Mapped[int] = mapped_column(Integer)
    reference: Mapped[str] = mapped_column(String(120), unique=True)
    created_at: Mapped[str] = mapped_column(String(32))

class ImportBatch(Base):
    __tablename__ = 'import_batches'
    id: Mapped[int] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(String(255))
    marketplace: Mapped[str] = mapped_column(String(80))
    store: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[str] = mapped_column(String(32))
    new_orders: Mapped[int] = mapped_column(Integer, default=0)
    updated_orders: Mapped[int] = mapped_column(Integer, default=0)
    duplicate_orders: Mapped[int] = mapped_column(Integer, default=0)
    skipped_orders: Mapped[int] = mapped_column(Integer, default=0, server_default='0')
    rejected_rows: Mapped[int] = mapped_column(Integer, default=0)

class ReturnRecord(Base):
    __tablename__ = 'returns'
    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(ForeignKey('orders.id'))
    item_id: Mapped[int] = mapped_column(ForeignKey('order_items.id'))
    quantity: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(String(200), default='')
    status: Mapped[str] = mapped_column(String(40), default='REQUESTED')
    resalable: Mapped[bool] = mapped_column(default=False)
    notes: Mapped[str] = mapped_column(Text, default='')
    created_at: Mapped[str] = mapped_column(String(32))

Base.metadata.create_all(engine)
def upgrade_inventory(connection):
    columns = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(inventory)")}
    if 'archived' not in columns:
        connection.exec_driver_sql("ALTER TABLE inventory ADD COLUMN archived BOOLEAN NOT NULL DEFAULT 0")

def upgrade_import_history(database):
    # Existing databases predate the separate count for changed orders a
    # seller chose to skip. Their historical duplicate counts stay intact.
    with database.begin() as connection:
        connection.exec_driver_sql("BEGIN IMMEDIATE")
        upgrade_inventory(connection)
        columns={row[1] for row in connection.exec_driver_sql("PRAGMA table_info(import_batches)")}
        if 'skipped_orders' not in columns:
            connection.exec_driver_sql("ALTER TABLE import_batches ADD COLUMN skipped_orders INTEGER NOT NULL DEFAULT 0")

upgrade_import_history(engine)
app = FastAPI(title='OrderLens API', version='1.0.0', description='Local, file-based marketplace operations')
API = '/api/v1'
FIELDS = ['order_id','order_date','order_status','order_item_id','sku','product_name','quantity','unit_price','currency','order_total','customer_name','shipping_address','shipping_provider','tracking_number','shipping_deadline']
REQUIRED = {'order_id','order_date','order_item_id','sku','quantity','unit_price'}
STATUS = {'new':'NEW','new order':'NEW','yeni':'NEW','confirmed':'CONFIRMED','onaylandı':'CONFIRMED','preparing':'PREPARING','hazırlanıyor':'PREPARING','ready to ship':'READY_TO_SHIP','shipped':'SHIPPED','kargolandı':'SHIPPED','delivered':'DELIVERED','teslim edildi':'DELIVERED','cancelled':'CANCELLED','canceled':'CANCELLED','iptal edildi':'CANCELLED','return requested':'RETURN_REQUESTED','returned':'RETURNED'}

def now(): return datetime.now(timezone.utc).isoformat()
def safe_cell(value: Any) -> str:
    s = str(value if value is not None else '')
    return "'" + s if s.lstrip().startswith(('=', '+', '-', '@', '\t', '\r')) else s
def money(value: Any) -> int:
    s = str(value).strip()
    if not s: raise ValueError('missing monetary value')
    if not re.fullmatch(r'(?:[0-9]+(?:[.,][0-9]{1,2})?|[0-9]{1,3}(?:\.[0-9]{3})+,[0-9]{1,2}|[0-9]{1,3}(?:,[0-9]{3})+\.[0-9]{1,2})', s):
        raise ValueError('invalid monetary value')
    if ',' in s and '.' in s:
        decimal = ',' if s.rfind(',') > s.rfind('.') else '.'
        s = s.replace('.' if decimal == ',' else ',', '').replace(decimal, '.')
    elif ',' in s:
        s = s.replace(',', '.')
    try:
        n = Decimal(s)
        if not n.is_finite() or n < 0 or n.as_tuple().exponent < -2: raise ValueError('invalid monetary value')
        if n > Decimal('999999999999.99'): raise ValueError('invalid monetary value')
        return int(n * 100)
    except InvalidOperation: raise ValueError('invalid monetary value')
def date(value: Any) -> str:
    s = str(value).strip()
    if isinstance(value, datetime): return value.date().isoformat()
    if re.fullmatch(r'\d{1,2}/\d{1,2}/\d{4}',s):
        a,b,_=s.split('/')
        if int(a)<=12 and int(b)<=12: raise ValueError('ambiguous date; use YYYY-MM-DD')
    for fmt in ('%Y-%m-%d','%d.%m.%Y','%d/%m/%Y','%m/%d/%Y','%Y/%m/%d'):
        try: return datetime.strptime(s, fmt).date().isoformat()
        except ValueError: pass
    raise ValueError('invalid or ambiguous date; use YYYY-MM-DD or DD.MM.YYYY')
def serialize(o: Order, private=False):
    d = {k: getattr(o,k) for k in ('id','marketplace','store','external_id','ordered_at','source_status','status','fulfillment','currency','total_minor','shipping_deadline','shipping_provider','tracking_number','notes','shipped_at')}
    if private: d.update(customer_name=o.customer_name, shipping_address=o.shipping_address)
    d['items'] = [{k:getattr(i,k) for k in ('id','external_item_id','sku','product_name','quantity','unit_price_minor')} for i in o.items]
    return d
def read_file(filename: str, content: bytes):
    if len(content) > 10_000_000: raise HTTPException(413, 'File exceeds 10 MB')
    ext = Path(filename).suffix.lower()
    if ext == '.csv':
        try: decoded = content.decode('utf-8-sig')
        except UnicodeDecodeError: raise HTTPException(422, 'CSV must be UTF-8')
        try: dialect = csv.Sniffer().sniff(decoded[:4096], delimiters=',;\t|')
        except csv.Error: dialect = csv.excel
        reader = csv.DictReader(io.StringIO(decoded), dialect=dialect)
        headers=reader.fieldnames or []
        if len(set(headers))!=len(headers) or any(not h.strip() for h in headers):
            raise HTTPException(422,'Invalid spreadsheet columns')
        rows=[]
        for row in reader:
            if len(rows)>=10000: raise HTTPException(413,'File exceeds 10,000 rows')
            if None in row: raise HTTPException(422,'Invalid spreadsheet columns')
            rows.append(row)
    elif ext == '.xlsx':
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as archive:
                if sum(entry.file_size for entry in archive.infolist())>50_000_000:
                    raise HTTPException(413,'Workbook exceeds expanded size limit')
            book=load_workbook(io.BytesIO(content), read_only=True, data_only=True)
            try:
                sheet=book.active
                if (sheet.max_row or 0)>10001: raise HTTPException(413,'File exceeds 10,000 rows')
                if (sheet.max_column or 0)>512: raise HTTPException(422,'Invalid spreadsheet columns')
                values=sheet.values
                headers=[str(v or '').strip() for v in next(values)]
                if len(set(headers))!=len(headers) or not all(headers):
                    raise HTTPException(422,'Invalid spreadsheet columns')
                rows=[]
                for row in values:
                    if len(rows)>=10000: raise HTTPException(413,'File exceeds 10,000 rows')
                    rows.append(dict(zip(headers,row)))
            finally: book.close()
        except HTTPException: raise
        except Exception: raise HTTPException(422, 'Invalid XLSX file')
    else: raise HTTPException(415, 'Only CSV and XLSX are supported')
    if len(rows) > 10000: raise HTTPException(413, 'File exceeds 10,000 rows')
    return headers,rows
def suggest(headers):
    aliases={'order_id':['order id','sipariş numarası','siparis no'],'order_date':['order date','sipariş tarihi'],'order_status':['status','durum'],'order_item_id':['item id','line id','satır id'],'product_name':['product','ürün adı'],'unit_price':['price','birim fiyat'],'order_total':['total','toplam'],'shipping_deadline':['deadline','kargo son tarihi']}
    aliases.update(quantity=['adet','miktar'], currency=['para birimi'], sku=['stok kodu','ürün kodu'],
                   shipping_provider=['kargo firması'], tracking_number=['takip numarası'],
                   customer_name=['müşteri adı'], shipping_address=['teslimat adresi'])
    aliases['order_item_id'].append('sipariş kalemi kimliği')
    aliases['order_status'].append('sipariş durumu')
    if not all(isinstance(h, str) and h.strip() for h in headers):
        raise HTTPException(422, 'Invalid spreadsheet columns')
    result={}
    for field in FIELDS:
        for h in headers:
            label=h.strip().casefold().replace('i\u0307','i')
            if (re.sub(r'[_\W]','',label) == field.replace('_','') or
                label.replace('ı','i') in [alias.replace('ı','i') for alias in aliases.get(field,[])]):
                result[field]=h; break
    return result
def normalize(rows, mapping, status_mapping=None):
    clean=[]; errors=[]
    if not isinstance(mapping, dict) or not all(isinstance(v,str) for v in mapping.values()):
        raise HTTPException(422,'Invalid mapping JSON')
    if status_mapping is not None and (not isinstance(status_mapping,dict) or any(v not in list(STATUS.values())+['UNKNOWN'] for v in status_mapping.values())):
        raise HTTPException(422,'Invalid status mapping')
    missing={field for field in REQUIRED if not mapping.get(field) or (rows and mapping[field] not in rows[0])}
    if missing: return [], [{'row':0,'reasons':['Missing mappings: '+', '.join(sorted(missing))]}]
    seen={}
    for n,row in enumerate(rows,2):
        try:
            def get(field):
                raw=row.get(mapping.get(field,''))
                if isinstance(raw, datetime): return raw.date().isoformat()
                return '' if raw is None else str(raw).strip()
            d={f:get(f) for f in FIELDS}
            if any(not d[f] for f in REQUIRED): raise ValueError('required field is empty')
            d['order_date']=date(d['order_date']); d['unit_price_minor']=money(d['unit_price'])
            if not re.fullmatch(r'-?[0-9]{1,9}',d['quantity']): raise ValueError('quantity must be a whole number')
            d['quantity']=int(d['quantity'])
            if d['quantity'] <= 0: raise ValueError('quantity must be positive')
            d['order_total_minor']=money(d['order_total']) if d['order_total'] else d['quantity']*d['unit_price_minor']
            d['shipping_deadline']=date(d['shipping_deadline']) if d['shipping_deadline'] else ''
            d['currency']=(d['currency'] or 'TRY').upper()
            if d['currency'] not in ('TRY','USD','EUR','MRU'): raise ValueError('unsupported currency')
            label=d['order_status'].casefold().replace('i\u0307','i').replace('_',' ')
            label={'hazirlaniyor':'hazırlanıyor','onaylandi':'onaylandı','kargolandi':'kargolandı',
                   'gönderime hazır':'ready to ship','kargoya hazır':'ready to ship','iade edildi':'returned',
                   'iade talep edildi':'return requested'}.get(label,label)
            d['status']=(status_mapping or {}).get(d['order_status'], STATUS.get(label,'UNKNOWN'))
            key=(d['order_id'],d['order_item_id'])
            if key in seen:
                if seen[key] != d: raise ValueError('conflicting duplicate order item')
                raise ValueError('duplicate order item row')
            seen[key]=d; clean.append(d)
        except (ValueError,TypeError) as e: errors.append({'row':n,'reasons':[str(e)],'data':row})
    # Keep each order atomic. A valid sibling row cannot represent a whole
    # order when another row is invalid or two rows disagree on the header.
    blocked = {str(e['data'].get(mapping['order_id'], '')).strip() for e in errors}
    groups = defaultdict(list)
    for line in clean: groups[line['order_id']].append(line)
    accepted = []
    for external_id, lines in groups.items():
        totals = {r['order_total_minor'] for r in lines if r['order_total']}
        headers = {(r['currency'], r['order_date'], r['order_status']) for r in lines}
        total = next(iter(totals), sum(r['quantity'] * r['unit_price_minor'] for r in lines))
        if external_id in blocked or len(totals)>1 or len(headers)>1 or total>2**63-1:
            continue
        for line in lines: line['order_total_minor'] = total
        accepted.extend(lines)
    accepted_ids = {line['order_id'] for line in accepted}
    error_rows = {e['row'] for e in errors}
    for n, raw in enumerate(rows, 2):
        key = str(raw.get(mapping['order_id'], '')).strip()
        if n not in error_rows and key not in accepted_ids:
            errors.append({'row':n,'reasons':[f'Conflicting or incomplete order: {key}'],'data':raw})
    return accepted, sorted(errors, key=lambda e:e['row'])
def inventory_event(db, sku, kind, qty, reference):
    previous = db.scalar(select(Movement).where(Movement.reference==reference))
    if previous:
        if (previous.sku, previous.kind, previous.quantity) != (sku, kind, qty):
            raise HTTPException(409,'Stock reference already used for a different movement')
        return False
    inv=db.scalar(select(Inventory).where(Inventory.sku==sku))
    if not inv: raise HTTPException(409, f'SKU {sku} is missing from inventory')
    if kind=='ORDER_RESERVATION':
        if inv.on_hand-inv.reserved < qty: raise HTTPException(409, f'Insufficient available stock: {sku}')
        inv.reserved += qty
    elif kind=='RESERVATION_RELEASE': inv.reserved -= qty
    elif kind=='SHIPMENT': inv.on_hand -= qty
    elif kind in ('INITIAL_STOCK','PURCHASE_RECEIPT','RETURN_RESTOCK','MANUAL_ADJUSTMENT'): inv.on_hand += qty
    if inv.on_hand<0 or inv.reserved<0 or (kind=='MANUAL_ADJUSTMENT' and inv.on_hand<inv.reserved):
        raise HTTPException(409,'Invalid inventory balance')
    db.add(Movement(sku=sku,kind=kind,quantity=qty,reference=reference,created_at=now()))
    return True

@app.get(API+'/health')
def health(): return {'status':'ok'}
@app.get(API+'/marketplaces')
def marketplaces(): return ['Trendyol','Hepsiburada','Amazon','n11','Independent store','Custom']
@app.get(API+'/imports/template')
def template():
    b=io.StringIO(); w=csv.writer(b); w.writerow(FIELDS)
    return Response(b.getvalue(),media_type='text/csv',headers={'Content-Disposition':'attachment; filename=orderlens-template.csv'})
def compare_order(order, lines, mapping):
    """Return only supplied changes. Absence of a stored line requires review."""
    first = lines[0]
    header = dict(source_status=first['order_status'], status=first['status'],
                  ordered_at=first['order_date'], currency=first['currency'], total_minor=first['order_total_minor'])
    for field in ('customer_name','shipping_address','shipping_provider','tracking_number','shipping_deadline'):
        if mapping.get(field) and first[field]:
            header[field] = first[field]
    changes = [field for field,value in header.items() if getattr(order,field)!=value]
    existing = {item.external_item_id:item for item in order.items}
    incoming = {line['order_item_id'] for line in lines}
    for line in lines:
        item = existing.get(line['order_item_id'])
        if (not item or any(getattr(item,field)!=line[field] for field in ('sku','quantity','unit_price_minor'))
                or (line['product_name'] and line['product_name']!=item.product_name)):
            changes.append('order_items')
            break
    if existing.keys()-incoming:
        changes.append('missing_order_items')
    return header, changes

def group_orders(lines):
    groups = defaultdict(list)
    for line in lines:
        groups[line['order_id']].append(line)
    return groups

@app.post(API+'/imports/preview')
async def preview(file: UploadFile=File(...), mapping: str=Form(''), marketplace:str=Form(''), store:str=Form('default'),status_mapping:str=Form('{}')):
    headers,rows=read_file(file.filename or '',await file.read(10_000_001))
    result={'filename':file.filename,'columns':headers,'mapping':suggest(headers),'rows':rows[:10],'row_count':len(rows)}
    if mapping:
        try: mp=json.loads(mapping); sm=json.loads(status_mapping)
        except json.JSONDecodeError: raise HTTPException(422,'Invalid mapping JSON')
        valid,errors=normalize(rows,mp,sm)
        result.update(valid_rows=len(valid),errors=errors)
        if marketplace:
            counts = dict(new=0, changed=0, duplicate=0)
            updates = []
            with workspace_sessions.get()() as db:
                for external_id,lines in group_orders(valid).items():
                    order=db.scalar(select(Order).where(Order.marketplace==marketplace,Order.store==store,Order.external_id==external_id))
                    if order is None:
                        counts['new']+=1
                        continue
                    _,changes=compare_order(order,lines,mp)
                    counts['changed' if changes else 'duplicate']+=1
                    if changes: updates.append({'order_id':external_id,'fields':changes})
            result.update(order_counts=counts,proposed_updates=updates)
    return result

@app.post(API+'/imports/confirm')
async def confirm(file: UploadFile=File(...), marketplace: str=Form(...), store: str=Form('default'), mapping: str=Form(...), status_mapping: str=Form('{}'), update_existing: bool=Form(False)):
    try: mp=json.loads(mapping); sm=json.loads(status_mapping)
    except json.JSONDecodeError: raise HTTPException(422,'Invalid mapping JSON')
    if not marketplace.strip() or not store.strip(): raise HTTPException(422,'Marketplace and store are required')
    _,rows=read_file(file.filename or '',await file.read(10_000_001)); clean,errors=normalize(rows,mp,sm)
    grouped=group_orders(clean)
    counts=Counter(new_orders=0,updated_orders=0,duplicate_orders=0,skipped_orders=0)
    with write_transaction() as db:
        for external_id,lines in grouped.items():
            first=lines[0]
            if any((r['currency'],r['order_date'],r['order_total_minor']) != (first['currency'],first['order_date'],first['order_total_minor']) for r in lines):
                errors.append({'row':0,'reasons':[f'Conflicting order header: {external_id}']}); continue
            order=db.scalar(select(Order).where(Order.marketplace==marketplace,Order.store==store,Order.external_id==external_id))
            if order:
                existing={i.external_item_id:i for i in order.items}
                if update_existing and order.status=='CANCELLED' and first['status']!='CANCELLED' and any(
                    db.scalar(select(Movement.id).where(Movement.reference==f'cancel:{order.id}:{i.id}'))
                    for i in order.items
                ):
                    raise HTTPException(409,'Review previously released stock before reopening this order')
                header_updates,changed=compare_order(order,lines,mp)
                if not changed: counts['duplicate_orders']+=1; continue
                if not update_existing: counts['skipped_orders']+=1; continue
                item_changed=any(r['order_item_id'] not in existing or (existing[r['order_item_id']].sku,existing[r['order_item_id']].quantity)!=(r['sku'],r['quantity']) for r in lines)
                if item_changed and any(db.scalar(select(Movement).where(Movement.reference==f'reserve:{order.id}:{i.id}')) for i in order.items):
                    raise HTTPException(409,f'Order {external_id} has reserved stock; review quantity or SKU changes manually')
                if set(existing)-{r['order_item_id'] for r in lines}:
                    raise HTTPException(409,'Updated order is missing existing item IDs')
                if first['status']=='CANCELLED' and not order.shipped_at:
                    release_for_cancellation(db, order)
                elif first['status'] in ('SHIPPED','DELIVERED','RETURN_REQUESTED','RETURNED'):
                    for item in order.items:
                        if has_movement(db, f'reserve:{order.id}:{item.id}'):
                            record_shipment(db,order,item)
                for key,value in header_updates.items(): setattr(order,key,value)
                for r in lines:
                    item=existing.get(r['order_item_id'])
                    if item:
                        item.sku=r['sku']; item.quantity=r['quantity']; item.unit_price_minor=r['unit_price_minor']
                        if r['product_name']: item.product_name=r['product_name']
                    else: db.add(OrderItem(order=order,external_item_id=r['order_item_id'],sku=r['sku'],product_name=r['product_name'],quantity=r['quantity'],unit_price_minor=r['unit_price_minor']))
                counts['updated_orders']+=1
            else:
                order=Order(marketplace=marketplace,store=store,external_id=external_id,ordered_at=first['order_date'],source_status=first['order_status'],status=first['status'],currency=first['currency'],total_minor=first['order_total_minor'],customer_name=first['customer_name'],shipping_address=first['shipping_address'],shipping_deadline=first['shipping_deadline'],shipping_provider=first['shipping_provider'],tracking_number=first['tracking_number'])
                db.add(order)
                for r in lines: db.add(OrderItem(order=order,external_item_id=r['order_item_id'],sku=r['sku'],product_name=r['product_name'],quantity=r['quantity'],unit_price_minor=r['unit_price_minor']))
                counts['new_orders']+=1
        batch=ImportBatch(filename=Path(file.filename or 'upload').name,marketplace=marketplace,store=store,created_at=now(),new_orders=counts['new_orders'],updated_orders=counts['updated_orders'],duplicate_orders=counts['duplicate_orders'],skipped_orders=counts['skipped_orders'],rejected_rows=len(errors))
        db.add(batch); db.flush(); batch_id=batch.id
    return {'id':batch_id,**counts,'rejected_rows':len(errors),'errors':errors}

@app.get(API+'/imports')
def imports():
    with workspace_sessions.get()() as db:
        return [{k:getattr(b,k) for k in ('id','filename','marketplace','store','created_at','new_orders','updated_orders','duplicate_orders','skipped_orders','rejected_rows')} for b in db.scalars(select(ImportBatch).order_by(ImportBatch.id.desc())).all()]
@app.get(API+'/imports/{batch_id}')
def import_detail(batch_id:int):
    with workspace_sessions.get()() as db:
        b=db.get(ImportBatch,batch_id)
        if not b: raise HTTPException(404,'Import not found')
        return {k:getattr(b,k) for k in ('id','filename','marketplace','store','created_at','new_orders','updated_orders','duplicate_orders','skipped_orders','rejected_rows')}

def filtered_orders(q,marketplace,status,fulfillment,start,end,sort):
    stmt=select(Order)
    if q: stmt=stmt.where((Order.external_id.contains(q)) | Order.items.any(OrderItem.sku.contains(q)))
    if marketplace: stmt=stmt.where(Order.marketplace==marketplace)
    if status: stmt=stmt.where(Order.status==status)
    if fulfillment: stmt=stmt.where(Order.fulfillment==fulfillment)
    if start: stmt=stmt.where(Order.ordered_at>=start)
    if end: stmt=stmt.where(Order.ordered_at<=end)
    order_by={'oldest':Order.ordered_at.asc(),'deadline':func.nullif(Order.shipping_deadline, '').asc().nulls_last(),'value':Order.total_minor.desc()}.get(sort,Order.ordered_at.desc())
    return stmt.order_by(order_by,Order.id.desc())

@app.get(API+'/orders')
def orders(q:str='',marketplace:str='',status:str='',fulfillment:str='',start:str='',end:str='',sort:str='newest',page:int=Query(1,ge=1),size:int=Query(25,ge=1,le=200)):
    with workspace_sessions.get()() as db:
        stmt=filtered_orders(q,marketplace,status,fulfillment,start,end,sort)
        total=db.scalar(select(func.count()).select_from(stmt.subquery()))
        result=db.scalars(stmt.offset((page-1)*size).limit(size)).all()
        return {'items':[serialize(o) for o in result],'total':total,'page':page,'size':size}

class OrderPatch(BaseModel):
    notes:str|None=None
    shipping_deadline:str|None=None
    shipping_provider:str|None=None
    tracking_number:str|None=None

@app.get(API+'/orders/{order_id}')
def order_detail(order_id:int):
    with workspace_sessions.get()() as db:
        o=db.get(Order,order_id)
        if not o: raise HTTPException(404,'Order not found')
        return serialize(o,True)
@app.get(API+'/orders/{order_id}/items')
def order_items(order_id:int): return order_detail(order_id)['items']
@app.patch(API+'/orders/{order_id}')
def update_order(order_id:int, patch:OrderPatch):
    with write_transaction() as db:
        o=db.get(Order,order_id)
        if not o: raise HTTPException(404,'Order not found')
        for k,v in patch.model_dump(exclude_unset=True).items():
            if k=='shipping_deadline' and v:
                try: v=date(v)
                except ValueError as error: raise HTTPException(422,str(error))
            setattr(o,k,v or '')
        db.flush(); return serialize(o,True)

class FulfillmentPatch(BaseModel):
    stage:str

def has_movement(db, reference):
    return db.scalar(select(Movement.id).where(Movement.reference==reference)) is not None

def record_shipment(db,order,item):
    inventory_event(db,item.sku,'SHIPMENT',item.quantity,f'ship:{order.id}:{item.id}')
    inventory_event(db,item.sku,'RESERVATION_RELEASE',item.quantity,f'ship-release:{order.id}:{item.id}')

@app.patch(API+'/orders/{order_id}/fulfillment')
def fulfill(order_id:int, patch:FulfillmentPatch):
    stages=['NEW','PREPARING','READY_TO_SHIP','SHIPPED','COMPLETED']
    if patch.stage not in stages: raise HTTPException(422,'Invalid fulfillment stage')
    with write_transaction() as db:
        o=db.get(Order,order_id)
        if not o: raise HTTPException(404,'Order not found')
        if patch.stage==o.fulfillment: return serialize(o)
        if o.status in FINISHED_SOURCE: raise HTTPException(409,'Marketplace status prevents further fulfillment')
        if stages.index(patch.stage) != stages.index(o.fulfillment)+1: raise HTTPException(409,'Move one stage at a time')
        if patch.stage=='SHIPPED':
            for i in o.items:
                inv=db.scalar(select(Inventory).where(Inventory.sku==i.sku))
                if not inv: raise HTTPException(409,f'SKU {i.sku} is missing from inventory')
                inventory_event(db,i.sku,'ORDER_RESERVATION',i.quantity,f'reserve:{o.id}:{i.id}')
                record_shipment(db,o,i)
            o.shipped_at=now()
        o.fulfillment=patch.stage; db.flush(); return serialize(o)

class InventoryCreate(BaseModel):
    sku:str=Field(min_length=1); product_name:str=''; category:str=''; location:str=''; on_hand:int=Field(0,ge=0); minimum:int=Field(0,ge=0)
class Adjustment(BaseModel):
    sku:str; quantity:int; reference:str=Field(min_length=1)
@app.get(API+'/inventory')
def inventory(q:str='', archived:bool=False):
    with workspace_sessions.get()() as db:
        stmt=select(Inventory).where(Inventory.archived == archived)
        if q: stmt=stmt.where(Inventory.sku.contains(q))
        return [{**{k:getattr(i,k) for k in ('id','sku','product_name','category','location','on_hand','reserved','minimum','archived')},'available':i.on_hand-i.reserved} for i in db.scalars(stmt.order_by(Inventory.sku))]

class InventoryArchive(BaseModel):
    archived: bool

@app.patch(API+'/inventory/{inventory_id}/archive')
def archive_inventory(inventory_id:int, payload:InventoryArchive):
    with write_transaction() as db:
        item = db.get(Inventory, inventory_id)
        if item is None:
            raise HTTPException(404, 'Stock card not found')
        item.archived = payload.archived
        return {'id': item.id, 'archived': item.archived}
@app.post(API+'/inventory',status_code=201)
def add_inventory(payload:InventoryCreate):
    with write_transaction() as db:
        existing = db.scalar(select(Inventory).where(Inventory.sku==payload.sku))
        if existing:
            raise HTTPException(409, 'SKU is archived. Restore it from Archived items.' if existing.archived else 'SKU exists')
        i=Inventory(**payload.model_dump(exclude={'on_hand'})); db.add(i); db.flush()
        if payload.on_hand: inventory_event(db,i.sku,'INITIAL_STOCK',payload.on_hand,f'initial:{i.sku}')
        return {'id':i.id,'sku':i.sku}
@app.post(API+'/inventory/adjustments')
def adjust(payload:Adjustment):
    with write_transaction() as db:
        # Earlier versions stored manual references verbatim. Preserve retries.
        legacy = db.scalar(select(Movement).where(Movement.kind=='MANUAL_ADJUSTMENT',Movement.reference==payload.reference))
        reference = legacy.reference if legacy else 'adjust:'+payload.reference
        inventory_event(db,payload.sku,'MANUAL_ADJUSTMENT',payload.quantity,reference)
        return {'ok':True}
@app.get(API+'/inventory/movements')
def movements():
    with workspace_sessions.get()() as db:
        return [{k:getattr(m,k) for k in ('id','sku','kind','quantity','reference','created_at')} for m in db.scalars(select(Movement).order_by(Movement.id.desc()).limit(500))]
@app.post(API+'/orders/{order_id}/reserve')
def reserve(order_id:int):
    with write_transaction() as db:
        o=db.get(Order,order_id)
        if not o: raise HTTPException(404,'Order not found')
        if o.status in FINISHED_SOURCE or o.shipped_at: raise HTTPException(409,'Marketplace status prevents further fulfillment')
        for i in o.items: inventory_event(db,i.sku,'ORDER_RESERVATION',i.quantity,f'reserve:{o.id}:{i.id}')
        return {'ok':True}
def release_for_cancellation(db, order):
    for item in order.items:
        reference = f'reserve:{order.id}:{item.id}'
        if has_movement(db,reference) and not has_movement(db,f'ship:{order.id}:{item.id}'):
            inventory_event(db,item.sku,'RESERVATION_RELEASE',item.quantity,f'cancel:{order.id}:{item.id}')

@app.post(API+'/orders/{order_id}/cancel')
def cancel(order_id:int):
    with write_transaction() as db:
        o=db.get(Order,order_id)
        if not o: raise HTTPException(404,'Order not found')
        if o.shipped_at or o.status in FINISHED_SOURCE-{'CANCELLED'}: raise HTTPException(409,'Shipped order requires a return')
        release_for_cancellation(db,o)
        o.status='CANCELLED'; return {'ok':True}

class ReturnCreate(BaseModel):
    order_id:int; item_id:int; quantity:int=Field(gt=0); reason:str=''; notes:str=''
class ReturnPatch(BaseModel):
    status:str; resalable:bool=False
@app.get(API+'/returns')
def returns():
    with workspace_sessions.get()() as db:
        rows = db.execute(select(ReturnRecord, Order.external_id, OrderItem.sku)
                          .join(Order, Order.id == ReturnRecord.order_id)
                          .join(OrderItem, OrderItem.id == ReturnRecord.item_id)
                          .order_by(ReturnRecord.id.desc()))
        fields = ('id','order_id','item_id','quantity','reason','status','resalable','notes','created_at')
        return [{**{k: getattr(r, k) for k in fields}, 'external_order_id': external_id, 'sku': sku}
                for r, external_id, sku in rows]
@app.post(API+'/returns',status_code=201)
def create_return(payload:ReturnCreate):
    with write_transaction() as db:
        item=db.get(OrderItem,payload.item_id)
        if not item or item.order_id!=payload.order_id: raise HTTPException(404,'Order item not found')
        if not item.order.shipped_at and item.order.status not in {'SHIPPED','DELIVERED','RETURNED','RETURN_REQUESTED'}:
            raise HTTPException(409,'Only shipped items can be returned')
        prior=db.scalar(select(func.coalesce(func.sum(ReturnRecord.quantity),0)).where(ReturnRecord.item_id==item.id))
        if prior+payload.quantity>item.quantity: raise HTTPException(409,'Return quantity exceeds sold quantity')
        r=ReturnRecord(**payload.model_dump(),created_at=now()); db.add(r); db.flush(); return {'id':r.id}
@app.patch(API+'/returns/{return_id}')
def update_return(return_id:int,payload:ReturnPatch):
    valid={'REQUESTED','AWAITING_RECEIPT','RECEIVED','INSPECTED','RESTOCKED','UNSELLABLE','CLOSED'}
    if payload.status not in valid: raise HTTPException(422,'Invalid return status')
    with write_transaction() as db:
        r=db.get(ReturnRecord,return_id)
        if not r: raise HTTPException(404,'Return not found')
        if payload.status == r.status: return {'id':r.id,'status':r.status}
        transitions={'REQUESTED':{'AWAITING_RECEIPT','RECEIVED'},'AWAITING_RECEIPT':{'RECEIVED'},'RECEIVED':{'INSPECTED'},
                     'INSPECTED':{'RESTOCKED','UNSELLABLE'},'RESTOCKED':{'CLOSED'},'UNSELLABLE':{'CLOSED'}}
        if payload.status not in transitions.get(r.status,set()): raise HTTPException(409,'Invalid return transition')
        if payload.status=='RESTOCKED':
            if r.status not in ('INSPECTED','RESTOCKED') or not payload.resalable: raise HTTPException(409,'Inspect and approve resalable item first')
            item=db.get(OrderItem,r.item_id)
            inventory_event(db,item.sku,'RETURN_RESTOCK',r.quantity,f'return:{r.id}')
        r.status=payload.status
        if payload.status!='CLOSED': r.resalable=payload.resalable
        return {'id':r.id,'status':r.status}

FINISHED_SOURCE={'SHIPPED','DELIVERED','CANCELLED','RETURN_REQUESTED','RETURNED'}

@app.get(API+'/analytics/summary')
def analytics():
    today=datetime.now(timezone.utc).date().isoformat()
    with workspace_sessions.get()() as db:
        orders=db.scalars(select(Order)).all(); inv=db.scalars(select(Inventory).where(Inventory.archived == False)).all()
        money_by_currency=defaultdict(lambda:{'gross':0,'cancelled':0,'completed':0})
        for o in orders:
            m=money_by_currency[o.currency]; m['gross']+=o.total_minor
            if o.status=='CANCELLED': m['cancelled']+=o.total_minor
            if o.fulfillment=='COMPLETED' or o.status=='DELIVERED': m['completed']+=o.total_minor
        return {'total_orders':len(orders),'preparing':sum(o.fulfillment in ('NEW','PREPARING') and o.status not in FINISHED_SOURCE for o in orders),'awaiting_shipment':sum(o.fulfillment=='READY_TO_SHIP' and o.status not in FINISHED_SOURCE for o in orders),'overdue':sum(bool(o.shipping_deadline and o.shipping_deadline<today and o.fulfillment not in ('SHIPPED','COMPLETED') and o.status not in FINISHED_SOURCE) for o in orders),'delivered':sum(o.status=='DELIVERED' for o in orders),'cancelled':sum(o.status=='CANCELLED' for o in orders),'returned':sum(o.status=='RETURNED' for o in orders),'unknown':sum(o.status=='UNKNOWN' for o in orders),'low_stock':sum(i.on_hand-i.reserved<=i.minimum for i in inv),'money':dict(money_by_currency),'marketplaces':dict(Counter(o.marketplace for o in orders)),'over_time':dict(Counter(o.ordered_at for o in orders))}
@app.get(API+'/assistant')
def assistant():
    a=analytics(); return [v for v in [{'message':f"{a['overdue']} orders are overdue",'href':'/shipping','count':a['overdue']},{'message':f"{a['unknown']} orders have unknown statuses",'href':'/orders?status=UNKNOWN','count':a['unknown']},{'message':f"{a['low_stock']} SKUs are at or below minimum stock",'href':'/inventory','count':a['low_stock']}] if v['count']]
@app.get(API+'/exports/orders')
def export_orders(format:str='csv',include_personal:bool=False,marketplace:str='',status:str='',q:str='',fulfillment:str='',start:str='',end:str='',sort:str='newest'):
    with workspace_sessions.get()() as db:
        records=db.scalars(filtered_orders(q,marketplace,status,fulfillment,start,end,sort)).all()
        headers=['marketplace','store','order_id','order_date','status','fulfillment','currency','total','sku','product','quantity']
        if include_personal: headers+=['customer_name','shipping_address']
        rows=[]
        for o in records:
            for i in o.items:
                row=[o.marketplace,o.store,o.external_id,o.ordered_at,o.status,o.fulfillment,o.currency,str(Decimal(o.total_minor)/100),i.sku,i.product_name,i.quantity]
                if include_personal: row += [o.customer_name,o.shipping_address]
                rows.append([safe_cell(v) for v in row])
    if format=='xlsx':
        wb=Workbook(); ws=wb.active; ws.append(headers)
        for r in rows: ws.append(r)
        b=io.BytesIO(); wb.save(b)
        return Response(b.getvalue(),media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',headers={'Content-Disposition':'attachment; filename=orders.xlsx'})
    if format!='csv': raise HTTPException(422,'Unsupported format')
    b=io.StringIO(); w=csv.writer(b); w.writerow(headers); w.writerows(rows)
    return Response(b.getvalue(),media_type='text/csv',headers={'Content-Disposition':'attachment; filename=orders.csv'})
@app.get(API+'/exports/inventory')
def export_inventory(format:str='csv', archived:bool=False):
    with workspace_sessions.get()() as db:
        records=db.scalars(select(Inventory).where(Inventory.archived == archived).order_by(Inventory.sku)).all()
        headers=['sku','product_name','category','location','on_hand','reserved','available','minimum']
        rows=[[safe_cell(i.sku),safe_cell(i.product_name),safe_cell(i.category),safe_cell(i.location),i.on_hand,i.reserved,i.on_hand-i.reserved,i.minimum] for i in records]
    if format=='xlsx':
        wb=Workbook();ws=wb.active;ws.append(headers)
        for row in rows: ws.append(row)
        b=io.BytesIO();wb.save(b)
        return Response(b.getvalue(),media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',headers={'Content-Disposition':'attachment; filename=inventory.xlsx'})
    if format!='csv': raise HTTPException(422,'Unsupported format')
    b=io.StringIO();w=csv.writer(b);w.writerow(headers);w.writerows(rows)
    return Response(b.getvalue(),media_type='text/csv',headers={'Content-Disposition':'attachment; filename=inventory.csv'})
@app.get(API+'/shipments')
def shipments(state:str=''):
    today=datetime.now(timezone.utc).date().isoformat()
    with workspace_sessions.get()() as db:
        records=db.scalars(select(Order).where(Order.status.not_in(('CANCELLED','RETURNED','RETURN_REQUESTED')))).all()
        if state=='board': records=[o for o in records if o.status not in FINISHED_SOURCE]
        elif state=='awaiting': records=[o for o in records if o.fulfillment not in ('SHIPPED','COMPLETED') and o.status not in FINISHED_SOURCE]
        elif state=='overdue': records=[o for o in records if o.shipping_deadline and o.shipping_deadline<today and o.fulfillment not in ('SHIPPED','COMPLETED') and o.status not in FINISHED_SOURCE]
        elif state=='missing_tracking': records=[o for o in records if (o.fulfillment in ('SHIPPED','COMPLETED') or o.status in ('SHIPPED','DELIVERED')) and not o.tracking_number]
        elif state=='shipped': records=[o for o in records if o.fulfillment in ('SHIPPED','COMPLETED') or o.status in ('SHIPPED','DELIVERED')]
        return [serialize(o) for o in records]
@app.post(API+'/exports/picking-list')
def picking_list(order_ids:list[int]):
    with workspace_sessions.get()() as db:
        grouped=defaultdict(lambda:{'quantity':0,'product_name':'','location':''})
        for o in db.scalars(select(Order).where(Order.id.in_(order_ids))):
            for i in o.items:
                g=grouped[i.sku]; g['quantity']+=i.quantity; g['product_name']=i.product_name
        inv={i.sku:i for i in db.scalars(select(Inventory).where(Inventory.sku.in_(grouped)))}
        for sku,g in grouped.items(): g['location']=inv[sku].location if sku in inv else ''; g['available']=inv[sku].on_hand-inv[sku].reserved if sku in inv else None
        return [{'sku':sku,**g} for sku,g in sorted(grouped.items())]


from .practice import install_practice_workspace
install_practice_workspace(app)
