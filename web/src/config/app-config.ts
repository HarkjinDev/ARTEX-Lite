import packageJson from "../../package.json";

const currentYear = new Date().getFullYear();

export const APP_CONFIG = {
  name: "ARTEX Lite",
  version: packageJson.version,
  copyright: `© ${currentYear}, ARTEX Lite.`,
  meta: {
    title: "ARTEX Lite — Safe Local Penetration Testing Console",
    description: "Simplified local ARTEX console with scope-centric agent guardrails and audit ledger",
  },
};
