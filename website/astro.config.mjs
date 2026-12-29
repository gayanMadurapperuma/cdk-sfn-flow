// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

// Served from https://gayanmadurapperuma.github.io/cdk-sfn-flow/ (GitHub Pages project site).
export default defineConfig({
  site: "https://gayanmadurapperuma.github.io",
  base: "/cdk-sfn-flow",
  integrations: [
    starlight({
      title: "cdk-sfn-flow",
      description:
        "Config-driven AWS Step Functions workflows for CDK. Describe behaviour, not states.",
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/gayanMadurapperuma/cdk-sfn-flow",
        },
      ],
      editLink: {
        baseUrl: "https://github.com/gayanMadurapperuma/cdk-sfn-flow/edit/main/website/",
      },
      customCss: ["./src/styles/custom.css"],
      sidebar: [
        { label: "Overview", link: "/" },
        {
          label: "Getting started",
          items: [{ autogenerate: { directory: "getting-started" } }],
        },
        { label: "Guides", items: [{ autogenerate: { directory: "guides" } }] },
        { label: "Examples", items: [{ slug: "examples/order-fulfilment" }] },
        {
          label: "Reference",
          items: [
            { label: "Configuration", slug: "reference/configuration" },
            { label: "Validation rules", slug: "reference/validation" },
            { label: "API reference", items: [{ autogenerate: { directory: "reference/api" } }] },
          ],
        },
        { label: "Operations", items: [{ slug: "operations/security" }] },
      ],
    }),
  ],
});
