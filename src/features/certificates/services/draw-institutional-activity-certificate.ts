import { readFile } from "node:fs/promises";
import path from "node:path";

import { rgb } from "pdf-lib";
import type { PDFDocument, PDFFont, PDFPage } from "pdf-lib";
import sharp from "sharp";

import { drawCertificateSigners } from "@/features/certificates/services/draw-certificate-design";
import { getInstitutionalRecognition } from "@/features/certificates/services/institutional-certificate-recognition";
import type { CertificateDocumentFonts, CertificateDocumentInput, CertificateTextRun } from "@/features/certificates/types/certificate.types";
import { centeredTextX, certificateSignerSlots, fitCertificateText, wrapPdfText } from "@/features/certificates/utils/certificate-pdf-layout";

const BRAND_DARK = rgb(12 / 255, 34 / 255, 29 / 255);
const BRAND_GREEN = rgb(177 / 255, 205 / 255, 100 / 255);
const WHITE = rgb(1, 1, 1);
const BODY_INK = rgb(0.40, 0.40, 0.40);
const NAME_INK = rgb(0.04, 0.04, 0.04);
const NAME_WIDTH = 478;
const CORNER_TILE = 48;

async function drawInstitutionalBrand(pdf: PDFDocument, page: PDFPage) {
  const width = page.getWidth();
  const height = page.getHeight();
  page.drawRectangle({ x: 0, y: 0, width, height, color: WHITE });
  const logoBytes = await readFile(path.join(process.cwd(), "public", "assets", "brand", "cci-logo.webp"));
  const logo = await pdf.embedPng(await sharp(logoBytes).trim().resize(620).png().toBuffer());
  const logoWidth = 184;
  const logoHeight = logo.height * logoWidth / logo.width;
  page.drawImage(logo, { width: logoWidth, height: logoHeight, x: (width - logoWidth) / 2, y: height - 39 - logoHeight });

  for (const corner of ["top-right", "bottom-left"]) {
    const right = corner === "top-right";
    const x = right ? width - 2 * CORNER_TILE : 0;
    const y = right ? height : 2 * CORNER_TILE;
    const triangle = right ? "M 0 0 L 0 1 L 1 1 Z" : "M 0 0 L 1 0 L 1 1 Z";
    for (const [tileX, tileY, color] of [[0, 0, BRAND_GREEN], [1, 0, BRAND_DARK], [0, 1, BRAND_DARK], [1, 1, BRAND_GREEN]] as const) {
      page.drawSvgPath(triangle, { x: x + tileX * CORNER_TILE, y: y - tileY * CORNER_TILE, scale: CORNER_TILE, color });
    }
  }
}

function drawTextLine(page: PDFPage, runs: CertificateTextRun[], size: number, y: number) {
  const widths = runs.map(({ text, font }) => font.widthOfTextAtSize(text, size));
  let x = (page.getWidth() - widths.reduce((total, width) => total + width, 0)) / 2;
  for (const [index, run] of runs.entries()) {
    page.drawText(run.text, { font: run.font, size, x, y, color: BODY_INK });
    x += widths[index];
  }
}

function fitRecipientName(name: string, font: PDFFont, lastBaseline: number, topLimit: number, minimumSize: number) {
  const text = name.normalize("NFC").trim().replace(/\s+/g, " ");
  const singleLineSize = Math.floor(NAME_WIDTH / font.widthOfTextAtSize(text, 1));
  const startingSize = Math.min(43, Math.max(29, singleLineSize));
  for (let size = startingSize; size >= minimumSize; size -= 1) {
    const lines = wrapPdfText(text, font, size, NAME_WIDTH);
    const lineHeight = size + 4;
    const firstBaseline = lastBaseline + (lines.length - 1) * lineHeight;
    if (lines.length > 4 || firstBaseline + font.heightAtSize(size, { descender: false }) > topLimit
      || lines.some((line) => font.widthOfTextAtSize(line, size) > NAME_WIDTH)) continue;
    return { lines, size, lineHeight, firstBaseline, lastBaseline };
  }
  return null;
}

function drawRecipientName(page: PDFPage, name: NonNullable<ReturnType<typeof fitRecipientName>>, font: PDFFont, speaker: boolean) {
  for (const [index, line] of name.lines.entries()) {
    page.drawText(line, { font, size: name.size, x: centeredTextX(line, font, name.size, page.getWidth()),
      y: name.firstBaseline - index * name.lineHeight, color: NAME_INK });
  }
  const x = (page.getWidth() - NAME_WIDTH) / 2;
  const y = name.lastBaseline - 21;
  page.drawLine({ start: { x, y }, end: { x: x + NAME_WIDTH, y }, color: speaker ? BODY_INK : NAME_INK, thickness: 0.8 });
}

function drawInstitutionalHeading(page: PDFPage, fonts: CertificateDocumentFonts, input: CertificateDocumentInput, lift: number) {
  const { regular, bold, emphasis } = fonts;
  const top = page.getHeight();
  if (input.heading?.trim()) {
    const [lines, size] = fitCertificateText(input.heading, regular, 430, 3, 15, 10, "El encabezado");
    lines.forEach((text, index) => drawTextLine(page, [{ text, font: regular }], size, top - 130 - index * 17));
  } else if (input.recipientType === "speaker") {
    drawTextLine(page, [{ text: "La ", font: regular }, { text: "Cámara de Comercio de Ica,", font: bold }], 15, top - 130);
    drawTextLine(page, [{ text: "otorga el presente certificado a:", font: regular }], 15, top - 148);
  } else {
    drawTextLine(page, [{ text: "La ", font: regular }, { text: "Cámara de Comercio de Ica", font: bold },
      { text: " otorga el", font: regular }], 15, top - 130);
    drawTextLine(page, [{ text: "presente certificado por haber participado en:", font: regular }], 15, top - 148);
  }
  const titleSize = 66;
  const subtitle = "de Reconocimiento";
  const subtitleSize = Math.min(66, 490 / emphasis.widthOfTextAtSize(subtitle, 1));
  for (const [text, size, topOffset] of [["Certificado", titleSize, 237], [subtitle, subtitleSize, 305]] as const) {
    page.drawText(text, { font: emphasis, size, color: BRAND_GREEN, x: centeredTextX(text, emphasis, size, page.getWidth()),
      y: top - topOffset + lift });
  }
}

export async function drawInstitutionalActivityCertificate(pdf: PDFDocument, page: PDFPage, input: CertificateDocumentInput,
  fonts: CertificateDocumentFonts) {
  const { regular, emphasis } = fonts;
  const top = page.getHeight();
  const signers = input.signers.toSorted((a, b) => a.sort_order - b.sort_order);
  const slots = signers.length ? certificateSignerSlots(signers.length).map((slot) => ({
    ...slot, top: signers.length === 4 ? slot.top - 20 : 216,
    width: signers.length === 4 ? Math.min(slot.width, 166) : slot.width,
  })) : [];
  const signatureTop = slots[0]?.top ?? 216;
  const dense = signers.length === 4;
  const mastheadLift = dense ? 17 : 0;
  const [date, dateSize] = fitCertificateText(input.dateText ? `Ica, ${input.dateText}` : "", regular, 400, 2, 15, 11, "La fecha");
  const dateY = Math.max(top - 586, signatureTop + 24) + Math.max(0, date.length - 1) * (dateSize + 4);
  fitCertificateText(input.participantName, emphasis, NAME_WIDTH, 4, 16, 16, "El nombre del destinatario");
  const fitBody = (compact: boolean) => {
    const { lines, size } = getInstitutionalRecognition(input, fonts, dense, compact);
    const lineHeight = size + (compact ? 2 : 4);
    const recognitionBottom = date.length ? dateY + (compact ? 24 : 32) : signatureTop + 42;
    const y = Math.max(top - 459, recognitionBottom + (lines.length - 1) * lineHeight);
    const name = fitRecipientName(input.participantName, emphasis, y + (compact ? 45 : 64), top - 320 + mastheadLift, compact ? 16 : 20);
    return { lines, size, lineHeight, y, name };
  };
  const preferredBody = fitBody(false);
  const body = preferredBody.name ? preferredBody : fitBody(true);
  if (!body.name) throw new Error("El nombre del destinatario no cabe de forma legible. Acorta el nombre o el título de la actividad.");

  await drawInstitutionalBrand(pdf, page);
  drawInstitutionalHeading(page, fonts, input, mastheadLift);
  drawRecipientName(page, body.name, emphasis, input.recipientType === "speaker");
  body.lines.forEach((line, index) => drawTextLine(page, line, body.size, body.y - index * body.lineHeight));
  date.forEach((text, index) => drawTextLine(page, [{ text, font: regular }], dateSize, dateY - index * (dateSize + 4)));
  await drawCertificateSigners(pdf, page, signers, slots, fonts, true);
}
