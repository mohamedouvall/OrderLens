# User guide

1. Add SKUs and initial quantities in Inventory if stock control is needed.
2. Download the generic order template, or use an existing CSV/XLSX export.
3. Select marketplace and store, upload the file, preview it and map columns.
4. Confirm the import and inspect rejected rows. Resolve unknown statuses manually.
5. Open orders to add notes, deadlines, providers and tracking numbers.
6. Use the fulfillment board to move orders through internal stages. These changes do not update a marketplace.
7. Export order rows in CSV or XLSX. Customer information is excluded by default.

## Practice in English

Choose **Open practice workspace** and expand **Practice scenarios (100)** on Overview. Select one of ten topics or search across all 100 exercises by number, order reference or task. Read the instructions and expected result, then use the arrow button to open the starting order or screen. For example, search **035** to combine two orders into a four-unit picking line, or **069** to check that a mapping change requires fresh validation. If a previous exercise changed your starting records, reset the practice data before beginning. **Close practice workspace** returns to My workspace and hides the shortcut in this browser. Reopen it in Settings. Closing practice preserves your exercises. Use two tabs at the same practice URL in the same browser profile for scenarios 091–096.

| Feature | What to try | What to check |
| --- | --- | --- |
| Connected stock workflow | Open LAB-CHAIN from the guide. Reserve five units, advance through Preparing and Ready to ship, then ship. Record a return for two from the order drawer. In Returns, select Received, Inspected and Restocked and approve resale. | In a second Inventory tab, LAB-01 starts at 20 on hand. Reservation leaves 15 available, shipping leaves 15 on hand and zero reserved, and restocking restores 17 on hand. |
| Cancellation, stock exceptions | Cancel LAB-CANCEL. Try to reserve LAB-SHORT and LAB-MISSING separately. | LAB-02 releases three units. LAB-05 needs seven units and has two. The missing stock card is LAB-UNLISTED. |
| Picking and packing | In Fulfillment, expand Picking and packing and select LAB-PICK. Select another eligible order to combine picks. | The single order has two lines. Picking totals are grouped by SKU and packing lists are grouped by order. Check off a line and open print preview. |
| Shipping, notes and alerts | Add tracking to LAB-TRACK, edit an internal note, then reopen the drawer. Follow the overdue and unknown-status alerts from Overview. | The changes persist. Find LAB-OVERDUE and LAB-UNKNOWN in their respective alert results. |
| Returns | Use LAB-RETURN for a new partial return, LAB-INSPECT to try the resale decision, and LAB-RESTOCK to review a completed stock movement. | Match the order reference and SKU on Returns. Filter movement history by the SKU in Inventory. |
| File imports | In Import / Export download the practice CSV or XLSX. Keep Trendyol and store Practice, preview, validate and enable updates. | One new two-line order, one changed order, one duplicate and one invalid row. On repeat, all three valid orders are duplicates. Reset before testing the second format from the same baseline. |
| Filters, exports and analytics | Filter Orders by marketplace and status, select a date range or fulfillment stage, change the sort and export the results. Open Analytics and Inventory's export links. | Compare filtered order references with the CSV/XLSX. Analytics has four separate currency totals. The inventory export contains 24 SKUs before any additions. |
| Navigation and language | Switch between EN and TR, reload and visit Settings and About. | The selected language persists. Source values and seller-entered text retain their original wording. |

## Türkçe deneme kılavuzu

**Deneme alanını aç** bağlantısını seçip Genel bakış sayfasında **Deneme senaryoları (100)** bölümünü açın. On konudan birini seçebilir veya 100 alıştırmayı numara, sipariş numarası ya da işlem adına göre arayabilirsiniz. Yönergeyi ve beklenen sonucu okuyup oklu düğmeyle ilgili siparişi veya ekranı açın. Örneğin iki sipariş için toplam dört birimlik toplama satırını görmek üzere **035**, eşleştirme değişince yeniden doğrulama gerektiğini denemek üzere **069** araması yapın. Önceki denemeler başlangıç verilerinizi değiştirdiyse **Deneme verilerini sıfırla** ile 100 siparişi ve 24 stok kartını geri yükleyebilirsiniz. 091–096 numaralı senaryolarda aynı tarayıcı profilinde aynı deneme adresini iki sekmede açın. **Deneme alanını kapat** ile Çalışma alanım’a dönülür ve bu tarayıcıdaki kısayol gizlenir. Alıştırmalar saklanır. Yeniden açmak için Ayarlar’ı kullanın.

| İşlem | Deneme ve beklenen sonuç |
| --- | --- |
| Stok ayırma, gönderim ve iade | LAB-CHAIN için 5 birim ayırıp siparişi hazırlayın ve gönderin. Ayrı Stok sekmesinde LAB-01 için başlangıçta elde 20 birim, ayırmadan sonra kullanılabilir 15 birim, gönderimden sonra elde 15 ve ayrılan 0 birim görünür. Siparişten 2 birim iade kaydedin. İadeler sayfasında teslim alma, inceleme ve yeniden stoğa ekleme aşamalarını tamamlayın. Son stok 17 birimdir. |
| İptal ve stok uyarıları | LAB-CANCEL iptal edilince LAB-02 için ayrılan 3 birim serbest kalır. LAB-SHORT için 7 birim gerekir, kullanılabilir stok 2'dir. LAB-MISSING için LAB-UNLISTED stok kartını oluşturup ayırma işlemini yeniden deneyin. |
| Toplama ve paketleme | Sipariş hazırlama sayfasında LAB-PICK'i seçin. İki ürün satırını kontrol edin. İkinci bir sipariş seçtiğinizde toplama listesi miktarları stok koduna göre birleştirir. Paketleme listesinde siparişler ayrı görünür. Bir satırı işaretleyip yazdırma önizlemesini açın. |
| Kargo, notlar ve uyarılar | LAB-TRACK'e kargo firması, takip numarası ve not ekleyin. Siparişi yeniden açarak kaydı doğrulayın. Genel bakıştaki uyarılardan LAB-OVERDUE ve LAB-UNKNOWN siparişlerine ulaşın. |
| İade kararları | LAB-RETURN ile kısmi iade açın. LAB-INSPECT ile yeniden satışa uygunluk kararını deneyin. LAB-RESTOCK için Stok hareketleri bölümünde iadenin stoğa işlendiğini doğrulayın. |
| Dosya aktarımı | İçe / dışa aktar sayfasından örnek CSV veya XLSX dosyasını indirin. Trendyol ve Practice ile eşleştirmeyi doğrulayın. Bir yeni sipariş, bir değişiklik, bir yinelenen sipariş ve bir hatalı satır görünür. Güncellemeleri etkinleştirip aktarımı onaylayın. Tekrarda geçerli üç sipariş de yinelenmiş görünür. Diğer dosya türünü başlangıç verileriyle denemek için deneme alanını sıfırlayın. |
| Arama, raporlar ve dil | Siparişleri pazaryeri, durum, hazırlık aşaması ve tarihe göre süzün. CSV/XLSX çıktısındaki siparişleri karşılaştırın. Analizler sayfasında dört para birimini, stok çıktısında 24 stok kartını kontrol edin. EN/TR seçimini değiştirip sayfayı yenileyin ve dil seçiminin korunduğunu doğrulayın. |

## Discontinued items · Satıştan kaldırılan ürünler

In Inventory, choose **Archive item** to hide a discontinued SKU from active stock and low-stock alerts. Its balance, order lines, returns and stock movements are preserved. Choose **Archived items → Restore item** to bring it back. The inventory export follows the selected view.

Stok sayfasında **Ürünü arşivle** seçeneği ürünü aktif listeden ve düşük stok uyarılarından kaldırır. Stok bakiyesi, sipariş kalemleri, iadeler ve stok hareketleri saklanır. Geri almak için **Arşivlenen ürünler → Ürünü geri yükle** seçeneğini kullanın. Stok çıktısında seçili listedeki ürünler yer alır.
