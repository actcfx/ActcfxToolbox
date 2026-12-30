// 刪除前的確認：整個行程、地點、飯店、帳目、成員和還錢紀錄都用這一個，不管從哪裡刪除。
// 對話框（DeleteDialog）由電腦版、手機版和元件總覽各放一個。表單裡的子行程和備案也確認，資訊和注意事項不確認。
interface Request {
    title: string;
    answer: (ok: boolean) => void;
}

let current = $state.raw<Request | null>(null);

export const deleteRequest = {
    /** 對話框的標題；null 是沒有問題 */
    get title(): string | null {
        return current?.title ?? null;
    },
};

/** 回答目前的問題；沒有問題時不做事 */
export function answerDelete(ok: boolean): void {
    const req = current;
    current = null;
    req?.answer(ok);
}

/** 打開確認的對話框。同時只有一個，新的會取消舊的。沒有名稱時用 what（例如「子行程」）說明 */
export function confirmDelete(name: string, what = ""): Promise<boolean> {
    answerDelete(false);
    const title = !name.trim() && what ? `刪除這個${what}？` : `刪除「${name.trim() || "未命名"}」？`;
    return new Promise((answer) => (current = { title, answer }));
}

/** 確認之後才執行 */
export async function askDelete(name: string, run: () => void, what = ""): Promise<void> {
    if (await confirmDelete(name, what)) run();
}
