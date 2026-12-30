/** 名稱的第一個字（使用者看到的一個字，例如一個表情符號），英文用大寫。沒有名稱時是空字串 */
export function initial(name: string): string {
    const text = name.trim();
    const first = typeof Intl.Segmenter === "function" ? [...new Intl.Segmenter().segment(text)][0]?.segment : [...text][0];
    if (!first) return "";
    // 大寫會變成兩個字的字母（ß）維持原樣
    const upper = first.toUpperCase();
    return upper.length === first.length ? upper : first;
}
