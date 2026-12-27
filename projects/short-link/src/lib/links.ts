// 讀取和修改短網址（後端在 worker/index.ts）。密碼記在這台裝置，下次不用再輸入。
import { callApi, messageOf as message, savedPassword as saved, savePassword as save } from "@toolbox/shared/ui/password";

export { ApiError } from "@toolbox/shared/ui/password";
export type Link = { code: string; url: string };

const SLUG = "short-link";
const API = `/${SLUG}/api/links`;

export const shortUrl = (code: string) => `${location.origin}/s/${code}`;
export const savedPassword = () => saved(SLUG);
export const savePassword = (password: string) => save(SLUG, password);
// 送出前已經檢查過網址和代碼的格式，伺服器回傳 400 時只剩網址太長
export const messageOf = (error: unknown) => message(error, { 400: "網址過長", 404: "這個短網址已經刪除", 409: "代碼已使用" });

/** 全部的短網址，新的在前。也用來確認密碼 */
export const listLinks = async (password: string) => (await callApi(API, password)).json() as Promise<Link[]>;

/** code 是自訂的代碼。空字串時由伺服器產生，相同的網址會得到同一個短網址 */
export const createLink = async (password: string, url: string, code: string) => (await callApi(API, password, { method: "POST", body: JSON.stringify({ url, code }) })).json() as Promise<Link>;

export async function removeLink(password: string, code: string): Promise<void> {
    await callApi(`${API}/${code}`, password, { method: "DELETE" });
}
