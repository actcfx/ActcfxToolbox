<script lang="ts">
    import { Button, IconButton, ListRow, TextField, TopBar } from "@toolbox/shared/ui";
    import { ic } from "@toolbox/shared/icons";
    import { reflow } from "@toolbox/shared/ui/motion";
    import { copyLater, copyText } from "@toolbox/shared/ui/copy";
    import { ApiError, createLink, listLinks, messageOf, removeLink, savedPassword, savePassword, shortUrl, type Link } from "../../lib/links";
    import { cleanCode, codeError } from "../../lib/code";
    import { cleanUrl, isShortUrl } from "../../lib/url";

    // 短網址：輸入密碼後，貼上網址就建立短網址並複製，也可以自訂代碼。下面是建立過的短網址，新的在前。
    //   screen：checking 是用記住的密碼登入中，這時不顯示表單，畫面才不會閃一下。
    const narrow = matchMedia("(max-width: 760px)");
    let phone = $state(narrow.matches);
    let password = $state(savedPassword());
    let screen = $state<"checking" | "login" | "open">(savedPassword() ? "checking" : "login");
    let url = $state("");
    let code = $state("");
    let error = $state("");
    let codeHint = $state("");
    let busy = $state(false);
    let links = $state.raw<Link[]>([]);
    let copied = $state("");
    let asking = $state("");
    let timer = 0;
    let form: HTMLFormElement | undefined = $state();
    const submit = () => form?.requestSubmit();

    $effect(() => {
        const sync = () => (phone = narrow.matches);
        narrow.addEventListener("change", sync);
        return () => narrow.removeEventListener("change", sync);
    });
    $effect(() => {
        document.documentElement.classList.toggle("phone", phone);
    });
    /** 網址的中文不要顯示成 % 編碼；太長時只顯示前面 */
    const readable = (href: string) => {
        let text = href.replace(/^https?:\/\//, "");
        try {
            text = decodeURI(text);
        } catch {
            // 編碼不完整的網址照原本的樣子顯示
        }
        return text.length > 80 ? `${text.slice(0, 79)}…` : text;
    };
    /** 密碼失效（例如在伺服器換過）時，回到輸入密碼的畫面 */
    function fail(e: unknown) {
        if (e instanceof ApiError && e.status === 409) return void (codeHint = messageOf(e));
        error = messageOf(e);
        if (!(e instanceof ApiError) || e.status !== 401) return;
        savePassword("");
        password = "";
        screen = "login";
    }
    async function login() {
        busy = true;
        try {
            links = await listLinks(password);
            savePassword(password);
            screen = "open";
            error = "";
        } catch (e) {
            fail(e);
            screen = "login";
        }
        busy = false;
    }
    if (savedPassword()) login();

    function enter(e: SubmitEvent) {
        e.preventDefault();
        if (!busy && password) login();
    }
    function done(code: string) {
        copied = code;
        clearTimeout(timer);
        timer = window.setTimeout(() => (copied = ""), 2000);
    }
    async function copy(code: string) {
        if (await copyText(shortUrl(code))) done(code);
    }
    async function shorten(e: SubmitEvent) {
        e.preventDefault();
        if (busy || !url.trim()) return;
        const href = cleanUrl(url);
        const custom = cleanCode(code);
        error = !href ? "請輸入 http 或 https 開頭的網址" : isShortUrl(href, location.host) ? "已是短網址" : "";
        codeHint = custom && codeError(custom);
        if (error || codeHint) return;
        busy = true;
        try {
            const made = createLink(password, href, custom);
            const ok = await copyLater(made.then((l) => shortUrl(l.code)));
            const link = await made;
            if (!links.some((l) => l.code === link.code)) links = [link, ...links];
            url = "";
            code = "";
            if (ok) done(link.code);
        } catch (e) {
            fail(e);
        }
        busy = false;
    }
    async function drop(code: string) {
        try {
            await removeLink(password, code);
        } catch (e) {
            // 已經在其他裝置刪除：結果一樣
            if (!(e instanceof ApiError) || e.status !== 404) return fail(e);
        }
        links = links.filter((l) => l.code !== code);
    }
</script>

<main>
    <div class="head">
        <TopBar title="短網址" {phone}>
            {#snippet leading()}<IconButton icon={ic.back} label="回到首頁" href="/" size={phone ? "lg" : "md"} />{/snippet}
        </TopBar>
    </div>
    {#if screen !== "checking"}
        <div class="content page-in">
            <section class="panel">
                {#if screen === "open"}
                    <form class="make" bind:this={form} onsubmit={shorten}>
                        <div class="grow"><TextField id="url" label="網址" placeholder="貼上網址" inputmode="url" {phone} bind:value={url} invalid={!!error} hint={error} oninput={() => (error = "")} /></div>
                        <div class="code"><TextField id="code" label="自訂代碼" placeholder="自訂代碼（可留空）" inputmode="url" {phone} bind:value={code} invalid={!!codeHint} hint={codeHint} oninput={() => (codeHint = "")} /></div>
                        <!-- 有兩個欄位時，要有送出按鈕，按 Enter 才會送出 -->
                        <input type="submit" hidden />
                        <Button label="縮短並複製" size={phone ? "lg" : "md"} disabled={busy || !url.trim()} onclick={submit} />
                    </form>
                {:else}
                    <form bind:this={form} onsubmit={enter}>
                        <div class="grow"><TextField id="password" type="password" label="密碼" placeholder="密碼" {phone} bind:value={password} invalid={!!error} hint={error} oninput={() => (error = "")} /></div>
                        <Button label="登入" size={phone ? "lg" : "md"} disabled={busy || !password} onclick={submit} />
                    </form>
                {/if}
            </section>
            {#if screen === "open" && links.length}
                <div class="rows">
                    {#each links as l (l.code)}
                        <div class="item" animate:reflow>
                            {#snippet confirm()}
                                <div class="ask">
                                    <Button label="取消" variant="soft" size={phone ? "lg" : "sm"} onclick={() => (asking = "")} />
                                    <Button label="確定刪除" variant="soft" tone="warn" size={phone ? "lg" : "sm"} onclick={() => drop(l.code)} />
                                </div>
                            {/snippet}
                            <ListRow title="{phone ? '' : location.host}/s/{l.code}" sub={readable(l.url)} children={asking === l.code ? confirm : undefined}>
                                {#snippet actions()}
                                    <IconButton icon={copied === l.code ? ic.check : ic.copy} label={copied === l.code ? "已複製" : `複製 /s/${l.code}`} size={phone ? "lg" : "sm"} onclick={() => copy(l.code)} />
                                    <IconButton icon={ic.trash} label="刪除 /s/{l.code}" size={phone ? "lg" : "sm"} onclick={() => (asking = asking === l.code ? "" : l.code)} />
                                {/snippet}
                            </ListRow>
                        </div>
                    {/each}
                </div>
            {/if}
        </div>
    {/if}
</main>

<style>
    .head {
        position: sticky;
        top: 0;
        z-index: 10;
        box-sizing: border-box;
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) 0;
        background: var(--bg);
    }
    .content {
        box-sizing: border-box;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-3);
        width: 100%;
        max-width: 800px;
        margin-inline: auto;
        padding: var(--space-3) var(--space-5) var(--space-16);
    }
    .panel {
        --field-bg: var(--fill);
        padding: var(--space-3);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    form {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
    }
    .grow {
        flex: 1;
        min-width: 0;
    }
    .code {
        flex: none;
        width: 208px;
    }
    .rows {
        --row-bg: var(--fill);
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--space-row);
        padding: var(--space-3);
        border-radius: var(--radius-l);
        background: var(--panel);
    }
    .item:not(:first-child) :global(.lr) {
        border-top-left-radius: var(--radius-xs);
        border-top-right-radius: var(--radius-xs);
    }
    .item:not(:last-child) :global(.lr) {
        border-bottom-left-radius: var(--radius-xs);
        border-bottom-right-radius: var(--radius-xs);
    }
    .ask {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
    }
    :global(.phone) .head {
        padding: 0;
    }
    :global(.phone) .content {
        gap: var(--space-5);
        padding: var(--space-2) var(--space-4) var(--space-16);
    }
    /* 手機：網址自己一行，代碼和按鈕在下一行 */
    :global(.phone) .make {
        flex-wrap: wrap;
    }
    :global(.phone) .make .grow {
        flex-basis: 100%;
    }
    :global(.phone) .code {
        flex: 1;
        width: auto;
        min-width: 0;
    }
    :global(.phone) .panel,
    :global(.phone) .rows {
        padding: 0;
        border-radius: 0;
        background: transparent;
    }
</style>
