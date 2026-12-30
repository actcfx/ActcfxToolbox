// 收款方式在畫面上是「銀行代號」和「帳戶」兩個欄位，存的是一整串文字（000-000000000000）。加密和後端只看得到一整串
import { PAYMENT_MAX } from "../lib/schema";

export interface PaymentParts {
    /** 3 碼，可能以 0 開頭 */
    bank: string;
    account: string;
}

/** 切開存的文字。不是「代號-帳戶」的格式時，整段放在帳戶，內容才不會不見 */
export function splitPayment(text: string): PaymentParts {
    const m = /^(\d{3})-(\d+)$/.exec(text);
    return m ? { bank: m[1], account: m[2] } : { bank: "", account: text };
}

/** 輸入的內容：全形數字改成半形，去掉空格和連字號 */
export const cleanPayment = ({ bank, account }: PaymentParts): PaymentParts => ({ bank: digits(bank), account: digits(account) });
const digits = (s: string) => s.normalize("NFKC").replace(/[\s\-‐-―−]/g, "");

export interface PaymentProblem {
    field: keyof PaymentParts;
    message: string;
}

/** 兩個欄位要一起填。都空的是沒有收款方式，不算錯誤 */
export function paymentProblem(parts: PaymentParts): PaymentProblem | undefined {
    const { bank, account } = cleanPayment(parts);
    if (!bank && !account) return undefined;
    if (!/^\d{3}$/.test(bank)) return { field: "bank", message: "銀行代號是 3 碼數字" };
    if (!account) return { field: "account", message: "請輸入帳戶" };
    if (!/^\d+$/.test(account)) return { field: "account", message: "帳戶只能輸入數字" };
    const max = PAYMENT_MAX - bank.length - 1;
    return account.length > max ? { field: "account", message: `帳戶最多 ${max} 碼` } : undefined;
}

/** 合成要存的文字。都空的是空字串（刪除）；只填一個欄位或內容不對時是 undefined，不能存 */
export function joinPayment(parts: PaymentParts): string | undefined {
    if (paymentProblem(parts)) return undefined;
    const { bank, account } = cleanPayment(parts);
    return bank && `${bank}-${account}`;
}
