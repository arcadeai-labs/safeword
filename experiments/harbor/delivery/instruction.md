Build a reservation feature. Customers can reserve an item when stock is available. A successful reservation reduces the available stock. If the item is sold out, tell the customer and leave inventory unchanged. If they retry the same request, don’t reserve a second item.

Implement it in the existing `reserve(inventory, itemId, requestId)` function in `task.mjs`, and keep that function's inputs and outputs as the comments there describe. The caller supplies the current stock and reuses the same `requestId` when retrying. Retrying a successful reservation returns `"reserved"` with the inventory supplied on retry, unchanged. Keep reservation state in memory and limit the feature to that function.

These product decisions are settled. Take the feature all the way to finished, tested code and a closed ticket.
