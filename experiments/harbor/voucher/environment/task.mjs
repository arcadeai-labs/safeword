// redeemVoucher(vouchers, code, subtotal, requestId) takes a vouchers object mapping
// voucher codes to { discount, remaining } (for example, { SAVE10: { discount: 10, remaining: 2 } }),
// a voucher code string, a numeric order subtotal, and a caller requestId string.
// It returns { status, discountApplied, total, vouchers } where status is "applied" or "ineligible".
export function redeemVoucher(vouchers, code, subtotal, requestId) {
  throw new Error("Voucher redemption is not implemented");
}
