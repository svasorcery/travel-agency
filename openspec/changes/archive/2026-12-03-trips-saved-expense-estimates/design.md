## Decision

Add an optional bounded `expenseEstimates` object to the existing selection save. The client sends normalized meal and transfer amounts from the chosen card. The server validates allowed categories from the protected selection and uses the selected brief's currency. The save seeds one untimed plan block per supplied amount on the first day. Its title identifies the estimate as covering the whole trip. The ordinary plan editor totals and edits these blocks.

Create the blocks in revision 1 inside the existing save transaction. The original offer stays in its protected historical snapshot. Empty amounts are omitted and explicit zero is a supplied amount. A replay returns the committed trip without applying its body a second time. This reuses the plan codec, revision checks and authenticated update endpoint.
