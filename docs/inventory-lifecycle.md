# Inventory lifecycle

`available = on_hand - reserved`. Initial stock and adjustments alter on-hand. A reservation for a confirmed order alters reserved only. Shipping alters on-hand and releases reserved. Cancelling an unshipped order releases a reservation. Returns are recorded by order item; only an inspected, explicitly resalable return may be restocked. Every movement has a unique reference, so retrying an operation does not apply it twice.

The quantities are local estimates. An order imported without a matching SKU cannot be reserved, and missing sales or purchases make the balance incomplete.
