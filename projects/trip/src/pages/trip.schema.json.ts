// 建置時輸出 /trip/trip.schema.json（YAML 格式說明，給 AI 和編輯器使用）
import { jsonSchema } from "../lib/schema";

export function GET() {
    const schema = {
        $id: "https://tool.actcfx.net/trip/trip.schema.json",
        title: "旅攜歸 行程檔",
        ...jsonSchema(),
    };
    return new Response(JSON.stringify(schema, null, 2), { headers: { "content-type": "application/json" } });
}
