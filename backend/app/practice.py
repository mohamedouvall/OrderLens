"""Local practice database, starter scenarios, and repeatable import samples."""
import csv
import io
from collections import Counter
from datetime import date, timedelta
from threading import Lock

from fastapi import HTTPException, Request
from fastapi.responses import Response
from openpyxl import Workbook
from sqlalchemy import create_engine, delete, event, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool
from starlette.concurrency import run_in_threadpool

from . import main as core

PREFIX = '/api/practice/v1'
APP_ID = 0x4F4C444D
MARKETS = ['Trendyol', 'Hepsiburada', 'Amazon', 'n11', 'Independent store', 'Custom']
CURRENCIES = ['TRY', 'TRY', 'USD', 'TRY', 'EUR', 'MRU']
NAMES = ['Canvas tote', 'Stoneware cup', 'Pocket journal', 'Tea strainer', 'Desk tray', 'Linen towel',
         'Pen set', 'Cable organizer', 'Felt sleeve', 'Cork coaster', 'Glass bottle', 'Key pouch',
         'Cotton scarf', 'Travel case', 'Book stand', 'Lunch bag', 'Wall hook', 'Card wallet',
         'Steel ruler', 'Notebook', 'Zipper pouch', 'Desk mat', 'Clip set', 'Utility basket']
# External ID, source state, internal stage, SKU number, units, relative deadline.
CASES = [
    ('LAB-CHAIN','CONFIRMED','NEW',1,5,1),
    ('LAB-CANCEL','CONFIRMED','PREPARING',2,3,2),
    ('LAB-PICK','CONFIRMED','READY_TO_SHIP',3,2,0),
    ('LAB-OVERDUE','NEW','NEW',4,1,-2),
    ('LAB-SHORT','CONFIRMED','NEW',5,7,2),
    ('LAB-MISSING','CONFIRMED','NEW',0,1,None),
    ('LAB-TRACK','SHIPPED','SHIPPED',6,3,-3),
    ('LAB-RETURN','DELIVERED','COMPLETED',7,4,None),
    ('LAB-INSPECT','RETURN_REQUESTED','COMPLETED',8,3,None),
    ('LAB-RESTOCK','RETURNED','COMPLETED',9,2,None),
    ('LAB-UNKNOWN','UNKNOWN','NEW',10,1,None),
    ('LAB-CANCELLED','CANCELLED','NEW',11,2,None),
    ('LAB-IMPORT','NEW','NEW',12,1,None),
    ('LAB-UPDATE','NEW','NEW',12,1,None),
]


def seed(db, today):
    from .main import Inventory, Order, OrderItem, ReturnRecord, ImportBatch
    for n,name in enumerate(NAMES,1):
        sku=f'LAB-{n:02}'
        product=Inventory(sku=sku,product_name=name,category=['Stationery','Home','Accessories'][(n-1)%3],
                          location=f'A-{n:02}',minimum=4)
        db.add(product)
        db.flush()
        stock=20 if n==1 else 2 if n==5 else 120
        core.inventory_event(db,sku,'INITIAL_STOCK',stock,f'initial:{sku}')
    cases=list(CASES)
    for n in range(1,87):
        state,stage=[('NEW','NEW'),('CONFIRMED','PREPARING'),('CONFIRMED','READY_TO_SHIP'),
                     ('SHIPPED','SHIPPED'),('DELIVERED','COMPLETED'),('CANCELLED','NEW')][n%6]
        if stage in ('SHIPPED','COMPLETED') and n%12 in (3,4):
            state='CONFIRMED'  # The seller progressed faster than the last imported source status.
        cases.append((f'SAMPLE-{n:03}',state,stage,13+n%12,1+n%3,n%8-2))
    batches=Counter()
    for index,(key,state,stage,product,qty,due) in enumerate(cases):
        market=0 if key in ('LAB-IMPORT','LAB-UPDATE') else (index//3)%6
        purchased=(today-timedelta(days=0 if index<len(CASES) else 1+index%28)).isoformat()
        order=Order(marketplace=MARKETS[market],store='Practice',external_id=key,ordered_at=purchased,
                    source_status='Review pending' if state=='UNKNOWN' else state.lower(),status=state,
                    fulfillment=stage,currency=CURRENCIES[market],total_minor=0,
                    shipping_deadline=(today+timedelta(days=due)).isoformat() if due is not None else '')
        db.add(order)
        db.flush()
        items=[(product,qty)]
        if key=='LAB-PICK' or (key.startswith('SAMPLE') and index%4==0):
            items.append((13+(index+2)%12,1))
        for pos,(n,quantity) in enumerate(items,1):
            sku=f'LAB-{n:02}' if n else 'LAB-UNLISTED'
            item=OrderItem(order=order,external_item_id=f'{key}-{pos}',sku=sku,
                           product_name=NAMES[n-1] if n else 'Sample accessory',quantity=quantity,
                           unit_price_minor=1000+50*n)
            db.add(item)
            db.flush()
            order.total_minor+=item.unit_price_minor*quantity
            if stage!='NEW' or state=='CANCELLED':
                core.inventory_event(db,sku,'ORDER_RESERVATION',quantity,f'reserve:{order.id}:{item.id}')
            if stage in ('SHIPPED','COMPLETED'):
                core.record_shipment(db,order,item)
            if key in ('LAB-INSPECT','LAB-RESTOCK'):
                record=ReturnRecord(order_id=order.id,item_id=item.id,quantity=1,reason='Size',
                                    status='INSPECTED' if key=='LAB-INSPECT' else 'RESTOCKED',
                                    resalable=key=='LAB-RESTOCK',created_at=core.now())
                db.add(record)
                db.flush()
                if record.resalable:
                    core.inventory_event(db,sku,'RETURN_RESTOCK',1,f'return:{record.id}')
        if state=='CANCELLED': core.release_for_cancellation(db,order)
        if stage in ('SHIPPED','COMPLETED'):
            order.shipped_at=purchased+'T12:00:00+00:00'
            if key!='LAB-TRACK':
                order.shipping_provider='Demo carrier'
                order.tracking_number=f'FICTION-{index:03}'
        batches[order.marketplace]+=1
    for market,count in batches.items():
        db.add(ImportBatch(filename='Practice starter data',marketplace=market,store='Practice',
                           created_at=core.now(),new_orders=count))


def install_practice_workspace(app):
    db_path=core.DB_PATH.with_name(core.DB_PATH.name+'.practice.sqlite3')
    engine=create_engine(f'sqlite:///{db_path}',connect_args={'check_same_thread':False},poolclass=NullPool)
    event.listen(engine,'connect',core.foreign_keys)
    sessions=sessionmaker(engine)
    lock=Lock()
    ready=False

    def initialize():
        nonlocal ready
        with lock:
            if ready: return
            with engine.begin() as conn:
                conn.exec_driver_sql('BEGIN IMMEDIATE')
                marker=conn.exec_driver_sql('PRAGMA application_id').scalar()
                if marker!=APP_ID:
                    if marker or conn.exec_driver_sql("SELECT count(*) FROM sqlite_master WHERE type='table'").scalar():
                        raise RuntimeError('The practice database path already contains a different database.')
                    core.Base.metadata.create_all(conn)
                    with Session(conn) as db:
                        seed(db,date.today())
                        db.flush()
                    conn.exec_driver_sql(f'PRAGMA application_id={APP_ID}')
                else:
                    core.upgrade_inventory(conn)
            ready=True

    @app.middleware('http')
    async def route_practice(request:Request, call_next):
        path=request.scope['path']
        if not path.startswith(PREFIX+'/'):
            return await call_next(request)
        if not ready:
            await run_in_threadpool(initialize)
        if not path.startswith(PREFIX+'/practice/'):
            request.scope['path']=core.API+path[len(PREFIX):]
            request.scope['raw_path']=request.scope['path'].encode()
        token=core.workspace_sessions.set(sessions)
        try: return await call_next(request)
        finally: core.workspace_sessions.reset(token)

    def require_practice():
        if core.workspace_sessions.get() is not sessions:
            raise HTTPException(404,'Practice workspace required')

    @app.post(PREFIX+'/practice/reset')
    def reset_practice():
        require_practice()
        with core.write_transaction() as db:
            if db.connection().exec_driver_sql('PRAGMA application_id').scalar()!=APP_ID:
                raise HTTPException(409,'Practice database identity mismatch')
            for table in reversed(core.Base.metadata.sorted_tables):
                db.execute(delete(table))
            seed(db,date.today())
        return {'orders':100,'products':24}

    @app.get(PREFIX+'/practice/sample')
    def import_sample(format:str='csv'):
        require_practice()
        if format not in ('csv','xlsx'): raise HTTPException(422,'Unsupported format')
        with sessions() as db:
            base=db.scalar(select(core.Order).where(core.Order.external_id=='LAB-IMPORT'))
            day=base.ordered_at
        headers=['order_id','order_date','order_status','order_item_id','sku','product_name','quantity','unit_price','currency']
        def row(key,status='new',n=12,qty=1,pos=1):
            return [key,day,status,f'{key}-{pos}',f'LAB-{n:02}',NAMES[n-1],qty,f'{(1000+50*n)/100:.2f}','TRY']
        rows=[headers,row('LAB-IMPORT'),row('LAB-UPDATE','confirmed'),row('LAB-NEW',n=13),
              row('LAB-NEW',n=14,pos=2),row('LAB-INVALID',qty=0)]
        if format=='csv':
            buffer=io.StringIO()
            csv.writer(buffer).writerows(rows)
            data=buffer.getvalue().encode('utf-8-sig')
            mime='text/csv'
        else:
            wb=Workbook()
            for values in rows: wb.active.append(values)
            buf=io.BytesIO()
            wb.save(buf)
            data=buf.getvalue()
            mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        return Response(data,media_type=mime,headers={'Content-Disposition':f'attachment; filename=practice-orders.{format}'})
