import io
import os
import atexit
import tempfile
from pathlib import Path

_database_dir = tempfile.TemporaryDirectory(prefix='orderlens-tests-')
os.environ['ORDERLENS_DB'] = str(Path(_database_dir.name) / 'test.db')

from fastapi.testclient import TestClient
from openpyxl import Workbook
from app.main import Base, engine, app

client = TestClient(app)
atexit.register(_database_dir.cleanup)
atexit.register(engine.dispose)
CSV = b'order_id,order_date,order_status,order_item_id,sku,product_name,quantity,unit_price,currency,order_total\nA-1,2026-12-01,confirmed,1,USB-001,Cable,2,10.00,TRY,30.00\nA-1,2026-12-01,confirmed,2,CASE-002,Case,1,10.00,TRY,30.00\n'
MAPPING = {x:x for x in ['order_id','order_date','order_status','order_item_id','sku','product_name','quantity','unit_price','currency','order_total']}

def setup_function():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)


def test_archive_and_restore_preserve_balances_history_and_existing_orders():
    api = '/api/practice/v1'
    assert client.post(api+'/practice/reset').is_success
    def get(path): return client.get(api+path).json()
    card = next(i for i in get('/inventory') if i['sku']=='LAB-05')
    route = api+f"/inventory/{card['id']}/archive"
    old_alerts = get('/analytics/summary')['low_stock']
    ledger = get('/inventory/movements')
    for _ in range(2):
        assert client.patch(route,json={'archived':True}).is_success
    assert card['sku'] not in [i['sku'] for i in get('/inventory')]
    assert get('/inventory?archived=true') == [{**card, 'archived':True}]
    assert get('/analytics/summary')['low_stock'] == old_alerts-1
    assert get('/inventory/movements') == ledger
    assert get('/orders?q=LAB-SHORT')['items'][0]['items'][0]['sku']=='LAB-05'
    assert 'LAB-05' not in client.get(api+'/exports/inventory').text
    assert 'LAB-05' in client.get(api+'/exports/inventory?archived=true').text
    assert client.patch(route.replace(api,'/api/v1'),json={'archived':True}).status_code==404
    assert client.patch(route,json={'archived':False}).is_success
    assert next(i for i in get('/inventory') if i['sku']=='LAB-05') == card
    assert client.get('/api/v1/orders').json()['total']==0
    assert client.get('/api/v1/imports').json()==[]


def test_practice_workspace_isolation_reset_and_stock_workflow():
    prefix = '/api/practice/v1'
    assert upload().json()['new_orders'] == 1
    assert client.post('/api/v1/practice/reset').status_code == 404
    assert client.get('/api/v1/practice/sample').status_code == 404
    assert client.post(prefix + '/practice/reset').json() == {'orders': 100, 'products': 24}
    def order(key):
        matches = client.get(prefix + '/orders', params={'q': key}).json()['items']
        return next(o for o in matches if o['external_id'] == key)
    def inventory():
        return {r['sku']: (r['on_hand'], r['reserved'], r['available'])
                for r in client.get(prefix + '/inventory').json()}
    start = inventory()
    assert len(start) == 24
    orders = client.get(prefix + '/orders', params={'size': 100}).json()['items']
    assert len(orders) == 100
    assert len({o['marketplace'] for o in orders}) == 6
    assert len({o['fulfillment'] for o in orders}) == 5
    assert len(client.get(prefix + '/analytics/summary').json()['money']) == 4
    assert client.get(prefix + '/orders?q=A-1').json()['total'] == 0
    assert client.get('/api/v1/orders?q=LAB-CHAIN').json()['total'] == 0
    chain = order('LAB-CHAIN')
    route = prefix + f"/orders/{chain['id']}"
    assert client.post(route + '/reserve').is_success
    assert inventory()['LAB-01'] == (20, 5, 15)
    for stage in ['PREPARING', 'READY_TO_SHIP', 'SHIPPED']:
        assert client.patch(route + '/fulfillment', json={'stage': stage}).is_success
    assert inventory()['LAB-01'] == (15, 0, 15)
    rid = client.post(prefix + '/returns', json={'order_id': chain['id'],
                      'item_id': chain['items'][0]['id'], 'quantity': 2}).json()['id']
    for status in ['RECEIVED', 'INSPECTED', 'RESTOCKED', 'RESTOCKED']:
        assert client.patch(prefix + f'/returns/{rid}', json={'status': status, 'resalable': True}).is_success
    assert inventory()['LAB-01'] == (17, 0, 17)
    for key in ['LAB-SHORT', 'LAB-MISSING']:
        assert client.post(prefix + f"/orders/{order(key)['id']}/reserve").status_code == 409
    assert client.post(prefix + f"/orders/{order('LAB-CANCEL')['id']}/cancel").is_success
    assert inventory()['LAB-02'] == (120, 0, 120)
    assert client.post(prefix + '/practice/reset').is_success
    assert inventory() == start
    assert client.get('/api/v1/orders').json()['total'] == 1
    assert client.get('/api/v1/inventory').json() == []


def test_guided_scenario_expected_balances_amounts_and_shared_pick():
    prefix = '/api/practice/v1'
    assert client.post(prefix + '/practice/reset').is_success
    rows = client.get(prefix + '/orders', params={'size': 100}).json()['items']
    orders = {row['external_id']: row for row in rows}
    stock = {r['sku']: r for r in client.get(prefix + '/inventory').json()}
    assert {sku: stock[sku]['on_hand'] for sku in ['LAB-01', 'LAB-02', 'LAB-07', 'LAB-08', 'LAB-09']} == {
        'LAB-01': 20, 'LAB-02': 120, 'LAB-07': 116, 'LAB-08': 117, 'LAB-09': 119
    }
    assert stock['LAB-24']['location'] == 'A-24'
    assert orders['LAB-CHAIN']['total_minor'] == 5250
    assert orders['LAB-PICK']['total_minor'] == 4150
    assert {line['sku']: line['quantity'] for line in orders['LAB-PICK']['items']} == {'LAB-03': 2, 'LAB-17': 1}
    ids = [orders[ref]['id'] for ref in ['SAMPLE-001', 'SAMPLE-013']]
    pick = client.post(prefix + '/exports/picking-list', json=ids).json()
    assert {line['sku']: line['quantity'] for line in pick} == {'LAB-14': 4}
    assert orders['SAMPLE-004']['source_status'] == 'confirmed'
    assert orders['SAMPLE-004']['fulfillment'] == 'COMPLETED'
    def money():
        return client.get(prefix + '/analytics/summary').json()['money']
    before = money()['TRY']
    assert client.post(prefix + f"/orders/{orders['LAB-CANCEL']['id']}/cancel").is_success
    after = money()['TRY']
    assert after['cancelled'] - before['cancelled'] == 3300
    assert after['gross'] == before['gross']
    shipped = orders['SAMPLE-003']
    currency = shipped['currency']
    before = money()[currency]
    assert client.patch(prefix + f"/orders/{shipped['id']}/fulfillment", json={'stage': 'COMPLETED'}).is_success
    after = money()[currency]
    assert after['completed'] - before['completed'] == shipped['total_minor']
    assert after['gross'] == before['gross']


def test_practice_csv_and_excel_rehearsals():
    import json
    prefix = '/api/practice/v1'
    for ext in ['csv', 'xlsx']:
        assert client.post(prefix + '/practice/reset').is_success
        sample = client.get(prefix + '/practice/sample', params={'format': ext})
        assert sample.is_success
        files = {'file': ('practice.' + ext, sample.content)}
        mapping = client.post(prefix + '/imports/preview', files=files).json()['mapping']
        options = {'marketplace': 'Trendyol', 'store': 'Practice', 'mapping': json.dumps(mapping)}
        preview = client.post(prefix + '/imports/preview', files=files, data=options).json()
        assert preview['valid_rows'] == 4 and len(preview['errors']) == 1
        assert preview['order_counts'] == {'new': 1, 'changed': 1, 'duplicate': 1}
        result = client.post(prefix + '/imports/confirm', files=files,
                             data={**options, 'update_existing': 'true'}).json()
        assert (result['new_orders'], result['updated_orders'], result['duplicate_orders'], result['rejected_rows']) == (1, 1, 1, 1)
        repeat = client.post(prefix + '/imports/preview', files=files, data=options).json()
        assert repeat['order_counts'] == {'new': 0, 'changed': 0, 'duplicate': 3}


def test_independent_practice_scenarios_and_concurrent_reservation():
    from concurrent.futures import ThreadPoolExecutor
    prefix = '/api/practice/v1'
    assert client.post(prefix + '/practice/reset').is_success
    def get(route, **params):
        response = client.get(prefix + route, params=params)
        assert response.is_success, response.text
        return response.json()
    orders = {o['external_id']: o for o in get('/orders', size=100)['items']}
    assert 'LAB-OVERDUE' in {o['external_id'] for o in get('/shipments', state='overdue')}
    assert 'LAB-UNKNOWN' in {o['external_id'] for o in get('/orders', status='UNKNOWN')['items']}
    tracking = orders['LAB-TRACK']['id']
    def missing_tracking():
        return {o['id'] for o in get('/shipments', state='missing_tracking')}
    assert tracking in missing_tracking()
    assert client.patch(prefix + f'/orders/{tracking}', json={'tracking_number':'DEMO-101'}).is_success
    assert tracking not in missing_tracking()
    missing = orders['LAB-MISSING']['id']
    assert client.post(prefix + '/inventory', json={'sku':'LAB-UNLISTED','on_hand':1}).is_success
    assert client.post(prefix + f'/orders/{missing}/reserve').is_success
    short = orders['LAB-SHORT']['id']
    assert client.post(prefix + '/inventory/adjustments', json={'sku':'LAB-05','quantity':5,'reference':'test-top-up'}).is_success
    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = list(pool.map(lambda _: client.post(prefix + f'/orders/{short}/reserve'), range(2)))
    assert all(r.is_success for r in replies)
    stock = {r['sku']:r for r in get('/inventory')}
    assert (stock['LAB-05']['on_hand'],stock['LAB-05']['reserved'],stock['LAB-05']['available']) == (7,7,0)
    assert stock['LAB-01']['available'] == 20
    returns = {r['external_order_id']:r for r in get('/returns')}
    assert returns['LAB-RESTOCK']['status'] == 'RESTOCKED'
    inspected = returns['LAB-INSPECT']
    assert client.patch(prefix + f"/returns/{inspected['id']}",json={'status':'UNSELLABLE'}).is_success
    assert next(i for i in get('/inventory') if i['sku']==inspected['sku']) == stock[inspected['sku']]

def upload(content=CSV,name='orders.csv',**extra):
    return client.post('/api/v1/imports/confirm',files={'file':(name,content)},data={'marketplace':'Trendyol','store':'demo','mapping':__import__('json').dumps(MAPPING),**extra})

def test_csv_import_multiline_and_idempotency():
    r=upload(); assert r.status_code==200, r.text
    assert r.json()['new_orders']==1
    data=client.get('/api/v1/orders').json()
    assert data['total']==1 and len(data['items'][0]['items'])==2
    assert upload().json()['duplicate_orders']==1
    assert client.get('/api/v1/orders').json()['total']==1

def test_xlsx_import_and_invalid_rows():
    wb=Workbook(); ws=wb.active
    for line in CSV.decode().splitlines(): ws.append(line.split(','))
    b=io.BytesIO(); wb.save(b)
    assert upload(b.getvalue(),'orders.xlsx').json()['new_orders']==1
    bad=CSV+b'B-2,ambiguous,other,3,X,Thing,1,oops,TRY,1.00\n'
    r=upload(bad)
    assert r.json()['rejected_rows']==1
    assert r.json()['errors'][0]['row']==4

def test_preserves_notes_and_excludes_personal_export():
    upload(); oid=client.get('/api/v1/orders').json()['items'][0]['id']
    assert client.patch(f'/api/v1/orders/{oid}',json={'notes':'Keep this'}).status_code==200
    changed=CSV.replace(b'confirmed',b'shipped')
    assert upload(changed,update_existing='true').json()['updated_orders']==1
    assert client.get(f'/api/v1/orders/{oid}').json()['notes']=='Keep this'
    assert 'customer_name' not in client.get('/api/v1/exports/orders').text.splitlines()[0]

def test_inventory_lifecycle_and_return():
    upload(); order=client.get('/api/v1/orders').json()['items'][0]
    for sku in ('USB-001','CASE-002'):
        assert client.post('/api/v1/inventory',json={'sku':sku,'on_hand':20}).status_code==201
    oid=order['id']; assert client.post(f'/api/v1/orders/{oid}/reserve').status_code==200
    assert client.post(f'/api/v1/orders/{oid}/reserve').status_code==200
    inv={i['sku']:i for i in client.get('/api/v1/inventory').json()}
    assert (inv['USB-001']['on_hand'],inv['USB-001']['reserved'],inv['USB-001']['available'])==(20,2,18)
    for stage in ('PREPARING','READY_TO_SHIP','SHIPPED'):
        assert client.patch(f'/api/v1/orders/{oid}/fulfillment',json={'stage':stage}).status_code==200
    inv={i['sku']:i for i in client.get('/api/v1/inventory').json()}
    assert (inv['USB-001']['on_hand'],inv['USB-001']['reserved'])==(18,0)
    item=order['items'][0]
    r=client.post('/api/v1/returns',json={'order_id':oid,'item_id':item['id'],'quantity':1}).json()
    rid=r['id']
    assert client.patch(f'/api/v1/returns/{rid}',json={'status':'RESTOCKED','resalable':True}).status_code==409
    assert client.patch(f'/api/v1/returns/{rid}',json={'status':'RECEIVED'}).status_code==200
    assert client.patch(f'/api/v1/returns/{rid}',json={'status':'INSPECTED','resalable':True}).status_code==200
    assert client.patch(f'/api/v1/returns/{rid}',json={'status':'RESTOCKED','resalable':True}).status_code==200
    assert client.patch(f'/api/v1/returns/{rid}',json={'status':'RESTOCKED','resalable':True}).status_code==200
    inv={i['sku']:i for i in client.get('/api/v1/inventory').json()}
    assert inv['USB-001']['on_hand']==19

def test_formula_injection_and_picking():
    csv=CSV.replace(b'Cable',b'=2+2')
    upload(csv)
    exported=client.get('/api/v1/exports/orders').text
    assert "'=2+2" in exported
    oid=client.get('/api/v1/orders').json()['items'][0]['id']
    pick=client.post('/api/v1/exports/picking-list',json=[oid]).json()
    assert {x['sku']:x['quantity'] for x in pick}=={'USB-001':2,'CASE-002':1}

def test_blank_order_total_is_derived_for_multiline_order():
    data=CSV.replace(b'30.00\n',b'\n')
    assert upload(data).json()['new_orders']==1
    order=client.get('/api/v1/orders').json()['items'][0]
    assert order['total_minor']==3000

def test_import_rolls_back_on_reserved_item_change():
    upload(); order=client.get('/api/v1/orders').json()['items'][0]
    for sku in ('USB-001','CASE-002'):
        client.post('/api/v1/inventory',json={'sku':sku,'on_hand':20})
    client.post(f"/api/v1/orders/{order['id']}/reserve")
    changed=CSV.replace(b'USB-001,Cable,2',b'USB-001,Cable,3')
    result=upload(changed,update_existing='true')
    assert result.status_code==409
    refreshed=client.get(f"/api/v1/orders/{order['id']}").json()
    assert refreshed['items'][0]['quantity']==2
    assert len(client.get('/api/v1/imports').json())==1

def test_unknown_status_and_validation_preview():
    odd=CSV.replace(b'confirmed',b'not-an-official-status')
    assert upload(odd).json()['new_orders']==1
    assert client.get('/api/v1/orders').json()['items'][0]['status']=='UNKNOWN'
    bad=CSV.replace(b'2026-12-01',b'01/02/2026').replace(b'10.00,TRY',b'abc,TRY')
    r=client.post('/api/v1/imports/preview',files={'file':('bad.csv',bad)},data={'mapping':__import__('json').dumps(MAPPING)})
    assert r.status_code==200
    assert r.json()['valid_rows']==0 and len(r.json()['errors'])==2

def test_insufficient_stock_and_filtering():
    upload(); order=client.get('/api/v1/orders').json()['items'][0]
    client.post('/api/v1/inventory',json={'sku':'USB-001','on_hand':1})
    assert client.post(f"/api/v1/orders/{order['id']}/reserve").status_code==409
    inv={i['sku']:i for i in client.get('/api/v1/inventory').json()}
    assert inv['USB-001']['reserved']==0
    assert client.get('/api/v1/orders?q=CASE-002').json()['total']==1
    assert client.get('/api/v1/orders?marketplace=Amazon').json()['total']==0
    assert client.get('/api/v1/orders?page=0').status_code==422

def test_overdue_and_xlsx_export():
    content=CSV.replace(b'order_total\n',b'order_total,shipping_deadline\n').replace(b'30.00\n',b'30.00,2020-01-01\n')
    client.post('/api/v1/imports/confirm',files={'file':('orders.csv',content)},data={'marketplace':'Trendyol','store':'demo','mapping':__import__('json').dumps({**MAPPING,'shipping_deadline':'shipping_deadline'})})
    assert client.get('/api/v1/analytics/summary').json()['overdue']==1
    report=client.get('/api/v1/exports/orders?format=xlsx')
    assert report.status_code==200
    wb=__import__('openpyxl').load_workbook(io.BytesIO(report.content))
    assert wb.active.max_row==3
    assert len(client.get('/api/v1/shipments?state=overdue').json())==1

def test_inventory_export_escapes_formula_cells():
    client.post('/api/v1/inventory',json={'sku':'=SUM(1,1)','product_name':'Unsafe label','on_hand':3})
    report=client.get('/api/v1/exports/inventory')
    assert report.status_code==200 and "'=SUM(1,1)" in report.text
    xlsx=client.get('/api/v1/exports/inventory?format=xlsx')
    assert xlsx.status_code==200
    ws=__import__('openpyxl').load_workbook(io.BytesIO(xlsx.content)).active
    assert ws['A2'].value.startswith("'")

def test_turkish_excel_headers_native_date_and_free_item():
    from datetime import datetime
    book=Workbook(); sheet=book.active
    sheet.append(['SİPARİŞ NUMARASI','SİPARİŞ TARİHİ','Sipariş kalemi kimliği','Stok kodu','Adet','Birim fiyat','Sipariş durumu'])
    sheet.append(['TR-1',datetime(2026,12,3),'L1','FICTION',1,0,'İADE EDİLDİ'])
    buf=io.BytesIO(); book.save(buf)
    file={'file':('tr.xlsx',buf.getvalue())}
    preview=client.post('/api/v1/imports/preview',files=file).json()
    body={'mapping':__import__('json').dumps(preview['mapping']),'marketplace':'Custom','store':'QA'}
    result=client.post('/api/v1/imports/confirm',files=file,data=body)
    assert result.json()['new_orders']==1,result.text
    order=client.get('/api/v1/orders').json()['items'][0]
    assert (order['ordered_at'],order['total_minor'],order['status'])==('2026-12-03',0,'RETURNED')
    assert client.get('/api/v1/analytics/summary').json()['preparing']==0


def test_header_conflicts_and_invalid_siblings_are_atomic():
    for content in [CSV.replace(b'Case,1,10.00,TRY',b'Case,1,nope,TRY'),
                    CSV.replace(b'Case,1,10.00,TRY',b'Case,1,10.00,USD')]:
        result=upload(content).json()
        assert result['rejected_rows']==2 and result['new_orders']==0
    assert client.get('/api/v1/orders').json()['total']==0


def test_reference_inventory_and_imported_cancellation():
    data=CSV.splitlines()[0]+b'\n'+b'QA,2026-12-03,confirmed,L1,S1,Demo,5,12.00,TRY,60.00\n'
    client.post('/api/v1/inventory',json={'sku':'S1','on_hand':20})
    upload(data)
    order=client.get('/api/v1/orders').json()['items'][0]
    oid=order['id']
    def balance():
        row=client.get('/api/v1/inventory').json()[0]
        return row['on_hand'],row['reserved'],row['available']
    for _ in range(2): assert client.post(f'/api/v1/orders/{oid}/reserve').is_success
    assert balance()==(20,5,15)
    assert client.post('/api/v1/inventory/adjustments',json={'sku':'S1','quantity':-16,'reference':'qa-short'}).status_code==409
    for stage in ['PREPARING','READY_TO_SHIP','SHIPPED']:
        assert client.patch(f'/api/v1/orders/{oid}/fulfillment',json={'stage':stage}).is_success
    upload(data.replace(b'confirmed',b'shipped'),update_existing='true')
    assert balance()==(15,0,15)
    rid=client.post('/api/v1/returns',json={'order_id':oid,'item_id':order['items'][0]['id'],'quantity':2}).json()['id']
    for stage in ['RECEIVED','INSPECTED','RESTOCKED','RESTOCKED']:
        assert client.patch(f'/api/v1/returns/{rid}',json={'status':stage,'resalable':stage=='RESTOCKED'}).is_success
    assert balance()==(17,0,17)
    data=data.replace(b'QA,',b'QA2,')
    upload(data)
    oid=client.get('/api/v1/orders?q=QA2').json()['items'][0]['id']
    assert client.post(f'/api/v1/orders/{oid}/reserve').is_success
    upload(data.replace(b'confirmed',b'cancelled'),update_existing='true')
    assert balance()==(17,0,17)


def test_currency_separation_and_reimported_amount():
    upload()
    upload(CSV.replace(b'A-1',b'A-2').replace(b'TRY',b'EUR'))
    summary=client.get('/api/v1/analytics/summary').json()
    assert {k:v['gross'] for k,v in summary['money'].items()}=={'TRY':3000,'EUR':3000}
    assert upload(CSV.replace(b'TRY',b'USD'),update_existing='true').json()['updated_orders']==1
    assert client.get('/api/v1/orders?q=A-1').json()['items'][0]['currency']=='USD'
    assert client.get('/api/v1/orders/1').is_success
    assert client.patch('/api/v1/orders/1',json={'shipping_deadline':'bad'}).status_code==422

def test_preview_skip_and_stock_on_reported_shipment():
    import json
    upload()
    order=client.get('/api/v1/orders').json()['items'][0]
    for sku in ('USB-001','CASE-002'):
        client.post('/api/v1/inventory',json={'sku':sku,'on_hand':20})
    assert client.post(f"/api/v1/orders/{order['id']}/reserve").is_success
    incoming=CSV.replace(b'confirmed',b'shipped')
    def preview(data):
        return client.post('/api/v1/imports/preview',files={'file':('orders.csv',data)},
                           data={'mapping':json.dumps(MAPPING),'marketplace':'Trendyol','store':'demo'}).json()
    assert preview(CSV)['order_counts']=={'changed':0,'new':0,'duplicate':1}
    proposed=preview(incoming)
    assert proposed['order_counts']['changed']==1
    assert proposed['proposed_updates'][0]['fields']==['source_status','status']
    assert upload(incoming).json()['skipped_orders']==1
    assert preview(incoming)['order_counts']['changed']==1
    assert upload(incoming,update_existing='true').json()['updated_orders']==1
    assert upload(incoming,update_existing='true').json()['duplicate_orders']==1
    balances={i['sku']:(i['on_hand'],i['reserved']) for i in client.get('/api/v1/inventory').json()}
    assert balances=={'USB-001':(18,0),'CASE-002':(19,0)}
    assert client.get(f"/api/v1/orders/{order['id']}").json()['fulfillment']=='NEW'


def test_concurrent_retries_and_reference_collision():
    from concurrent.futures import ThreadPoolExecutor
    client.post('/api/v1/inventory',json={'sku':'A','on_hand':20})
    change={'sku':'A','quantity':-2,'reference':'same-request'}
    with ThreadPoolExecutor(max_workers=4) as pool:
        responses=list(pool.map(lambda _:client.post('/api/v1/inventory/adjustments',json=change),range(8)))
    assert all(r.is_success for r in responses)
    assert client.get('/api/v1/inventory').json()[0]['on_hand']==18
    assert client.post('/api/v1/inventory/adjustments',json={**change,'quantity':3}).status_code==409
    with ThreadPoolExecutor(max_workers=2) as pool:
        counts=[r.json()['new_orders'] for r in pool.map(lambda _:upload(),range(2))]
    assert sorted(counts)==[0,1]


def test_date_filter_pagination_board_and_export_on_large_batch():
    import csv
    header,first,*_=CSV.splitlines()
    data=b'\n'.join([header]+[first.replace(b'A-1',f'PAGE-{n:03}'.encode()).replace(b'2026-12-01',f'2026-12-{1+n%10:02}'.encode()) for n in range(32)])
    assert upload(data).json()['new_orders']==32
    assert len(client.get('/api/v1/orders?page=2').json()['items'])==7
    assert len(client.get('/api/v1/shipments?state=board').json())==32
    params={'start':'2026-12-03','end':'2026-12-04','fulfillment':'NEW','sort':'oldest'}
    listed=client.get('/api/v1/orders',params=params).json()
    exported=list(csv.DictReader(io.StringIO(client.get('/api/v1/exports/orders',params=params).text)))
    assert listed['total']==6
    assert [r['order_id'] for r in exported]==[o['external_id'] for o in listed['items']]


def test_template_preview_and_missing_required_mapping():
    import json
    template=client.get('/api/v1/imports/template').content
    result=client.post('/api/v1/imports/preview',files={'file':('template.csv',template)}).json()
    assert result['row_count']==0 and result['mapping']['order_item_id']=='order_item_id'
    result=client.post('/api/v1/imports/preview',files={'file':('orders.csv',CSV)},
                       data={'mapping':json.dumps({k:v for k,v in MAPPING.items() if k!='quantity'})}).json()
    assert result['valid_rows']==0 and 'quantity' in result['errors'][0]['reasons'][0]
    duplicate_headers=CSV.replace(b'sku,product_name',b'sku,sku')
    assert upload(duplicate_headers).status_code==422


def test_english_and_turkish_number_formats():
    from app.main import money,date
    import pytest
    for value in ['1,234.50','1.234,50','1234.5','1234,5']:
        assert money(value)==123450
    for ambiguous in ['1.234','1,234','12.34,50','1,2,3.45','NaN','1e6']:
        with pytest.raises(ValueError): money(ambiguous)
    assert date('12/31/2026')==date('31.12.2026')=='2026-12-31'
    with pytest.raises(ValueError): date('01/02/2026')
