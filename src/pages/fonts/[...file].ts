// 全站共用的字型檔、@font-face 和授權文字：/fonts/（內容在 packages/shared/fonts/）
import type { APIRoute } from "astro";
import { fontFiles } from "@toolbox/shared/fonts";

export const getStaticPaths = () => [...fontFiles().keys()].map((file) => ({ params: { file } }));

export const GET: APIRoute = ({ params }) => {
    const file = fontFiles().get(params.file!)!;
    return new Response(file.data, { headers: { "Content-Type": file.type } });
};
