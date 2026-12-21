import { Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

export interface ReportTable {
  title: string;
  columns: string[];
  rows: string[][];
}

export interface ReportSection {
  title: string;
  rows: Array<[string, string]>;
}

export interface ReportChart {
  title: string;
  type: "line" | "column" | "pie";
  labels: string[];
  series: Array<{ label: string; color: string; values: number[] }>;
}

function pieSector(cx: number, cy: number, radius: number, start: number, end: number): string {
  const point = (angle: number) => [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
  const [x1, y1] = point(start); const [x2, y2] = point(end);
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${large} 1 ${x2} ${y2} Z`;
}

function chartSvg(chart: ReportChart): string {
  const width = Math.max(720, chart.labels.length * 44); const height = 250;
  if (chart.type === "pie") {
    const palette = ["#173B63", "#D5A447", "#247A5A", "#A5651D", "#B74646", "#376B9C"];
    const slices = chart.series.length === 1
      ? chart.labels.map((label, index) => ({ label, color: palette[index % palette.length], value: chart.series[0].values[index] ?? 0 }))
      : chart.series.map((series) => ({ label: series.label, color: series.color, value: series.values.reduce((sum, value) => sum + value, 0) }));
    const total = slices.reduce((sum, slice) => sum + slice.value, 0);
    if (!total) return `<svg viewBox="0 0 720 240" role="img"><text x="360" y="120" text-anchor="middle" fill="#778397">لا توجد بيانات للفترة</text></svg>`;
    let angle = -Math.PI / 2;
    const paths = slices.filter((slice) => slice.value > 0).map((slice) => { const next = angle + (slice.value / total) * Math.PI * 2; const element = slice.value >= total ? `<circle cx="150" cy="120" r="90" fill="${escapeHtml(slice.color)}"/>` : `<path d="${pieSector(150, 120, 90, angle, next)}" fill="${escapeHtml(slice.color)}"/>`; angle = next; return element; }).join("");
    const legend = slices.map((slice, index) => `<text x="275" y="${42 + index * 28}" fill="#24384d" font-size="15">■ ${escapeHtml(slice.label)} · ${slice.value}</text>`).join("");
    return `<svg viewBox="0 0 720 250" role="img">${paths}${legend}</svg>`;
  }
  const plotWidth = width - 60; const plotHeight = 176; const left = 35; const top = 16; const bottom = top + plotHeight;
  const max = Math.max(1, ...chart.series.flatMap((item) => item.values));
  const grid = [0, 1, 2, 3, 4].map((tick) => `<line x1="${left}" y1="${top + tick * plotHeight / 4}" x2="${width - 12}" y2="${top + tick * plotHeight / 4}" stroke="#e4e9ef"/>`).join("");
  const labels = chart.labels.map((label, index) => { const stride = Math.ceil(chart.labels.length / 18); if (index % stride) return ""; const x = left + (index + .5) * plotWidth / Math.max(chart.labels.length, 1); return `<text x="${x}" y="${height - 15}" text-anchor="middle" fill="#69788a" font-size="10">${escapeHtml(label)}</text>`; }).join("");
  let shapes = "";
  if (chart.type === "column") {
    const group = plotWidth / Math.max(chart.labels.length, 1); const itemWidth = Math.min(24, group * .72 / chart.series.length);
    shapes = chart.series.map((series, seriesIndex) => series.values.map((value, index) => { const x = left + index * group + group / 2 + (seriesIndex - (chart.series.length - 1) / 2) * itemWidth - itemWidth / 2; const h = value / max * (plotHeight - 4); const denominator = chart.series.length === 1 ? series.values.reduce((sum, current) => sum + current, 0) : chart.series.reduce((sum, item) => sum + (item.values[index] ?? 0), 0); const share = denominator ? value / denominator * 100 : 0; return `<rect x="${x}" y="${bottom - h}" width="${Math.max(2, itemWidth - 2)}" height="${Math.max(1, h)}" rx="2" fill="${escapeHtml(series.color)}"/><text x="${x + itemWidth / 2 - 1}" y="${Math.max(top + 9, bottom - h - 3)}" text-anchor="middle" fill="${escapeHtml(series.color)}" font-size="8" font-weight="bold">${share.toFixed(0)}%</text>`; }).join("")).join("");
  } else {
    shapes = chart.series.map((series) => {
      const points = series.values.map((value, index) => `${left + (index + .5) * plotWidth / Math.max(chart.labels.length, 1)},${bottom - value / max * (plotHeight - 4)}`).join(" ");
      const labels = chart.labels.length <= 16 ? series.values.map((value, index) => { const denominator = chart.series.length === 1 ? series.values.reduce((sum, current) => sum + current, 0) : chart.series.reduce((sum, item) => sum + (item.values[index] ?? 0), 0); const share = denominator ? value / denominator * 100 : 0; const x = left + (index + .5) * plotWidth / Math.max(chart.labels.length, 1); const y = bottom - value / max * (plotHeight - 4); return `<text x="${x}" y="${Math.max(top + 9, y - 6)}" text-anchor="middle" fill="${escapeHtml(series.color)}" font-size="8" font-weight="bold">${share.toFixed(0)}%</text>`; }).join("") : "";
      return `<polyline points="${points}" fill="none" stroke="${escapeHtml(series.color)}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${labels}`;
    }).join("");
  }
  return `<svg viewBox="0 0 ${width} ${height}" role="img">${grid}${shapes}${labels}</svg>`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

function logoSvg(color = "#D5AD68"): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path d="M60 7 101 23v31c0 27-16 48-41 59C35 102 19 81 19 54V23z" fill="none" stroke="${color}" stroke-width="7"/><path d="M60 29v49M39 42h42M34 42 23 64h22L34 42zm52 0L75 64h22L86 42zM47 86h26" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export function buildReportHtml(input: { title: string; subtitle: string; generatedAt: string; sections: ReportSection[]; tables?: ReportTable[]; charts?: ReportChart[] }): string {
  const logo = `data:image/svg+xml,${encodeURIComponent(logoSvg())}`;
  const sections = input.sections.map((section) => `<section class="summary"><h2>${escapeHtml(section.title)}</h2><table>${section.rows.map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`).join("")}</table></section>`).join("");
  const tables = (input.tables ?? []).map((table) => `<section class="details"><h2>${escapeHtml(table.title)}</h2>${table.rows.length ? `<table class="ledger"><thead><tr>${table.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}</tr></thead><tbody>${table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : `<p class="empty">لا توجد سجلات خلال الفترة المسجلة.</p>`}</section>`).join("");
  const charts = (input.charts ?? []).map((chart) => `<section class="details chart"><h2>${escapeHtml(chart.title)}</h2>${chartSvg(chart)}</section>`).join("");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    @page{size:A4;margin:15mm 13mm 18mm}*{box-sizing:border-box}html,body{margin:0;color:#182536;font-family:Tahoma,Arial,sans-serif;direction:rtl;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-size:11px;line-height:1.65}.watermark{position:fixed;z-index:-1;inset:0;width:100%;height:100%;object-fit:contain;opacity:.05;transform:rotate(-14deg)}header{display:flex;align-items:center;gap:14px;background:#102a43;color:#fff;padding:15px 20px;border-radius:12px;margin-bottom:18px}.logo{width:56px;height:56px;flex:none}.brand{font-size:19px;font-weight:bold;color:#fff}.brand small{display:block;font-size:10px;color:#d4dce5;font-weight:normal}header .meta{margin-right:auto;text-align:left;color:#e1e8ef;font-size:9px}.title{margin:0 0 3px;font-size:17px;color:#102a43}.subtitle{margin:0 0 15px;color:#617184}.summary{margin:0 0 16px;break-inside:avoid}.summary h2,.details h2{font-size:13px;border-right:3px solid #c49a55;padding-right:8px;color:#102a43;margin:0 0 7px}.summary table,.ledger{width:100%;border-collapse:collapse;background:rgba(255,255,255,.86)}.summary tr:nth-child(even),.ledger tbody tr:nth-child(even){background:#f4f6f8}.summary th,.summary td,.ledger th,.ledger td{border:1px solid #dde3e9;padding:6px 8px;text-align:right}.summary th{width:57%;font-weight:normal;color:#56677a}.summary td{font-weight:bold}.details{margin-top:17px}.ledger{font-size:9px}.ledger thead{display:table-header-group}.ledger th{background:#173a5e;color:#fff;white-space:nowrap}.ledger tr{break-inside:avoid}.chart{break-inside:avoid}.chart svg{width:100%;height:auto;max-height:95mm}.empty{color:#758396}.footer{position:fixed;bottom:-11mm;left:0;right:0;border-top:1px solid #d7dee6;padding-top:4px;color:#778596;font-size:8px;display:flex;justify-content:space-between}.legal{font-size:9px;color:#66758a;margin-top:16px;border-top:1px solid #dce2e8;padding-top:8px}
    </style><title>${escapeHtml(input.title)} · مشوري</title></head><body><img class="watermark" src="${logo}"/><header><img class="logo" src="${logo}"/><div class="brand">مشوري <small>MASHORA · منصة الاستشارات القانونية</small></div><div class="meta">تقرير رسمي<br>${escapeHtml(input.generatedAt)}</div></header><h1 class="title">${escapeHtml(input.title)}</h1><p class="subtitle">${escapeHtml(input.subtitle)}</p>${sections}${charts}${tables}<p class="legal">هذا التقرير مستخرج آلياً من منصة مشوري بتاريخ إنشائه، ويعكس السجلات المتاحة في النظام وقت الإصدار.</p><div class="footer"><span>مشوري · تقرير مالي وإداري</span><span>وثيقة خاصة</span></div></body></html>`;
}

export function prepareReportPrintWindow(): Window | null {
  if (Platform.OS !== "web") return null;
  return window.open("about:blank", "_blank");
}

export async function exportReportPdf(html: string, fileName: string, printWindow?: Window | null): Promise<void> {
  if (Platform.OS === "web") {
    const target = printWindow ?? prepareReportPrintWindow();
    if (!target) throw new Error("تعذر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة لهذا الموقع ثم أعد المحاولة.");
    target.document.open();
    target.document.write(html);
    target.document.close();
    window.setTimeout(() => { target.focus(); target.print(); }, 400);
    return;
  }
  try {
    const file = await Print.printToFileAsync({ html, base64: false });
    await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: fileName });
  } catch (shareError) {
    try {
      await Print.printAsync({ html });
    } catch {
      throw shareError;
    }
  }
}

export function reportTimestamp(value = new Date()): string {
  return value.toLocaleString("ar-EG", { dateStyle: "long", timeStyle: "short" });
}

export function moneyText(value: number): string {
  return new Intl.NumberFormat("ar-EG", { style: "currency", currency: "EGP", maximumFractionDigits: 0 }).format(value || 0);
}

export function dateText(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("ar-EG");
}

export function statusText(value: string): string {
  return ({ PENDING: "معلق", AVAILABLE: "معتمد ومتاح", REVERSED: "ملغي أو مسترد", APPROVED: "معتمد وبانتظار التحويل", REJECTED: "مرفوض", PAID: "تم التحويل" } as Record<string, string>)[value] ?? value;
}
