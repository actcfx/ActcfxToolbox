/**
 * 兩個欄位只留一個（結束時間和停留時間）：這個欄位輸入正確的內容時，清空另一個；接著改成錯的或刪掉時，放回剛才清空的內容。
 * 回傳的函式給 oninput 和 onchange 用：other 是另一個欄位目前的內容，ok 是這個欄位有正確的內容，done 是已經離開欄位；結果是另一個欄位的新內容。
 */
export function exclusiveField(): (other: string, ok: boolean, done?: boolean) => string {
    let kept = "";
    return (other, ok, done = false) => {
        const back = other || kept;
        kept = ok && !done ? back : "";
        return ok ? "" : back;
    };
}
