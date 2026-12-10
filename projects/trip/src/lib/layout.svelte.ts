// 依可用的寬高動態決定版面。主要調整的目標：16:9 桌面（三欄）和 iPhone 17 Pro／18 Pro 直向（402×874）。
export type LayoutMode = "desk" | "mid" | "phone" | "phone-land";

/** 每天一欄的最小寬度（px），用來計算一次放幾天 */
export const DAY_MIN_WIDTH = 300;

class Layout {
    width = $state(1280);
    height = $state(800);

    constructor() {
        if (typeof window === "undefined") return;
        const update = () => {
            // visualViewport 在 iOS Safari 上會跟著網址列和鍵盤變化
            this.width = window.innerWidth;
            this.height = window.visualViewport?.height ?? window.innerHeight;
        };
        update();
        window.addEventListener("resize", update);
        window.visualViewport?.addEventListener("resize", update);
        window.addEventListener("orientationchange", update);
    }

    get mode(): LayoutMode {
        const landscape = this.width > this.height;
        if (landscape && this.height < 520 && this.width < 1000) return "phone-land";
        if (this.width < 720) return "phone";
        if (this.width < 1180) return "mid";
        return "desk";
    }

    get phone() {
        return this.mode === "phone" || this.mode === "phone-land";
    }
}

export const layout = new Layout();

/** 依容器寬度算出一次放幾天（至少 1 天） */
export function daysThatFit(width: number, total: number): number {
    return Math.max(1, Math.min(total, Math.floor(width / DAY_MIN_WIDTH)));
}
