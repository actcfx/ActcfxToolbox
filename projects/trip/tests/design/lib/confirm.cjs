// 刪除前的確認對話框：等它出現，按「刪除」（預設）或「取消」，等它消失（wait: false 時不等，用來看刪除的動畫）。回傳標題
module.exports = async (page, answer = '刪除', { wait = true } = {}) => {
    const dialog = page.locator('[role="dialog"]:is([aria-label^="刪除「"], [aria-label^="刪除這個"])');
    await dialog.waitFor();
    const title = await dialog.getAttribute('aria-label');
    await dialog.getByRole('button', { name: answer, exact: true }).click();
    if (wait) await dialog.waitFor({ state: 'detached' });
    return title;
};
