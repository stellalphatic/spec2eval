# Pagination skips a boundary item

Consecutive pages omit an item at the page boundary. Fix page(items, cursor, size) so clients can traverse all items exactly once. Preserve the first-page response and empty-page behavior. The cursor denotes the last returned item index.
