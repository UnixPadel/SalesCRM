// Sunucunun kabul ettiği her dosya türünün görüntüleyicideki karşılığı belli olmalı: yeni uzantı eklenince bu test hatırlatır.
import { expect, it } from "vitest";
import { ATTACHMENT_EXTENSIONS } from "../src/modules/sales-pipeline/domain";
import { viewerKind } from "../src/pipeline/attachments/viewerKind";

it("kabul edilen her uzantının görünümü bellidir", () => {
  expect(Object.fromEntries(ATTACHMENT_EXTENSIONS.map((e) => [e, viewerKind("a." + e)]))).toEqual({
    pdf: "pdf",
    jpg: "image",
    jpeg: "image",
    png: "image",
    gif: "image",
    webp: "image",
    heic: "heic",
    doc: "none",
    docx: "docx",
    xls: "none",
    xlsx: "xlsx",
    ppt: "none",
    pptx: "none",
    csv: "csv",
    txt: "text",
  });
});
