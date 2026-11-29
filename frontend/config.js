// Keep the existing GitHub Pages and native application installation stable.
// Cloudflare Pages and the future app subdomain use the new custom API domain.
(() => {
  const hostname=String(window.location?.hostname||"").toLowerCase();
  const onCloudflareApp=hostname==="edusentia-app.pages.dev"||hostname==="app.edusentia.com";
  // Fail closed: the isolated staging UI must NEVER call a production API.
  // This host is a dedicated staging Pages project, not an arbitrary preview.
  const staging=hostname==="edusentia-library-staging.pages.dev";
  window.EDS_MASTER_CONFIG = Object.freeze({
    apiBaseUrl: staging
      ? "https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev"
      : onCloudflareApp
        ? "https://api.edusentia.com"
        : "https://edusentia-enterprise-neon-api.edusentia-enterprise-neon.workers.dev",
    productName: "Edusentia Enterprise Neon Edition",
    productVersion: staging?"neon-v1.0.0-r42-teacher-staging":"neon-v1.0.0-r42",
    repositoryBasePath: staging||onCloudflareApp?"/":"/Edusentia-Enterprise-Neon-Edition/",
    logoPath: "assets/school-logo.png",
    // Cloudflare's public test site key works ONLY with the dedicated staging
    // test secret. Production retains its original hostname-bound Turnstile key.
    turnstileSiteKey: staging?"1x00000000000000000000AA":"0x4AAAAAAE9z98I97UNWfs7m",
    platformAdminPhoneE164: "233240240898",
    platformAdminPhoneDisplay: "+233 24 024 0898",
    environment: staging?"staging":"production"
  });
})();
