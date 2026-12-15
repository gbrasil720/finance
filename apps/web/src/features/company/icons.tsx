export function glyph(path: string) {
  return function LedgerIcon() {
    return (
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    );
  };
}
export const Subscription = glyph(
  "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M7 15h4",
);
export const Overview = glyph("M3 20h18M5 16l1-5m4 5 2-10m3 10 3-13");
export const Records = glyph(
  "M3 8V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v1M3 9h19l-2 10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2L3 9Zm5 4h6",
);
export const Bank = glyph("M2 8l10-5 10 5H2Zm5 3-1 6m7-6-1 6m7-6-1 6M3 21h18");
const wallet =
  "M10 6H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6M3 11h5m-1 6h4";
export const Payable = glyph(`${wallet}M12 12l9-9m-6 0h6v6`);
export const Receivable = glyph(`${wallet}M21 3l-9 9m0-6v6h6`);
export const CompanyIcon = glyph(
  "M2 21h20M4 21V6l10-3v18m0-12 6 2v10M8 9h2m-2 4h2m-2 8v-4h2v4",
);
export const Members = glyph(
  "M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20l.5-2a5 5 0 0 1 5-3.5h1a5 5 0 0 1 5 3.5l.5 2m2-16a4 4 0 0 1 0 8m1 3a6 6 0 0 1 5 5",
);
export const Audit = glyph(
  "M9 20H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v2M7 7h6m-6 4h3m12 5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0Zm-5.5-3v3l2 1.5",
);
export const NewCompany = glyph(
  "M3 21V6l10-3v8M3 21h7M7 9h2m-2 4h2m8-1v10m-5-5h10",
);
export const Reconcile = glyph("M3 5h10M3 12h6M3 19h10M12 12l3 3 6-7");
export const UploadTray = glyph(
  "M3 14v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4M12 15V3M7 8l5-5 5 5",
);
export const Statement = glyph(
  "M17 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1M7 7h6m-6 4h3m-3 4h2m3-2 3 3 7-7",
);
export const CashFlow = glyph("M3 3v17h18M6 14l5-5 4 4 6-8m-5 0h5v5");
export const Budget = glyph(
  "M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 2v4m10-4v4M3 9h18M7 17v-2m5 2v-5m5 5v-3",
);
export const Reports = glyph("M5 3h14v18H5zM8 7h8M8 17v-3m4 3v-7m4 7v-5");
export const Integration = glyph(
  "M8 3v5m8-5v5M5 8h14v2a7 7 0 0 1-14 0zM12 17v4",
);
export const Fiscal = glyph(
  "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM9 7h6m-6 4h6m-6 4h3",
);
export const Download = glyph("M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5");
const panel =
  "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM9 3v18";
export const CollapseRail = glyph(`${panel}m7-12-3 3 3 3`);
export const ExpandRail = glyph(`${panel}m4-12 3 3-3 3`);
