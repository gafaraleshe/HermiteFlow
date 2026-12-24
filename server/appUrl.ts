/** This site's own address, for links in emails and checkout. */
export const appUrl = () =>
  (process.env.APP_URL?.trim() || "https://flow.hermitelabs.com").replace(
    /\/+$/,
    ""
  );

/** The page a client opens to see, download and pay their invoice. */
export const invoiceUrl = (token: string) => `${appUrl()}/i/${token}`;
