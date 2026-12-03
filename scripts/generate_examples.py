"""Generate fictional sample files. Never touches the application database."""
import csv
from datetime import date, timedelta
from pathlib import Path
from openpyxl import Workbook

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ['order_id','order_date','order_status','order_item_id','sku','product_name','quantity','unit_price','currency','order_total','shipping_deadline']
products = [(f'SKU-{i:03d}',f'Example product {i}') for i in range(1,26)]
rows=[]
for n in range(1,101):
    status = 'delivered' if n%5==0 else 'cancelled' if n%11==0 else 'mystery status' if n%17==0 else 'confirmed'
    lines = 2 if n%4==0 else 1
    items = [products[(n+j)%len(products)] for j in range(lines)]
    total = sum(10+j for j in range(lines))
    for j,(sku,name) in enumerate(items):
        rows.append([f'DEMO-{n:04d}',(date(2026,11,1)+timedelta(days=n%30)).isoformat(),status,f'DEMO-{n:04d}-{j+1}',sku,name,1,f'{10+j}.00','TRY',f'{total}.00',(date(2026,12,1)+timedelta(days=n%12)).isoformat()])
dest=ROOT/'examples'/'orders';dest.mkdir(parents=True,exist_ok=True)
with (dest/'fictional-orders.csv').open('w',newline='',encoding='utf-8') as f:
    w=csv.writer(f);w.writerow(FIELDS);w.writerows(rows)
wb=Workbook();ws=wb.active;ws.append(FIELDS)
for row in rows[:20]: ws.append(row)
wb.save(dest/'fictional-orders.xlsx')
inv=ROOT/'examples'/'inventory';inv.mkdir(parents=True,exist_ok=True)
with (inv/'fictional-inventory.csv').open('w',newline='',encoding='utf-8') as f:
    w=csv.writer(f);w.writerow(['sku','product_name','on_hand','minimum','location'])
    for i,(sku,name) in enumerate(products): w.writerow([sku,name,3 if i%6==0 else 20,5,f'A-{i//10+1:02d}'])
bad=ROOT/'examples'/'invalid-imports';bad.mkdir(parents=True,exist_ok=True)
with (bad/'invalid-dates-and-prices.csv').open('w',newline='',encoding='utf-8') as f:
    w=csv.writer(f);w.writerow(FIELDS);w.writerow(['BAD-1','01/02/2026','new','1','SKU-001','Example',1,'oops','TRY',10,''])
