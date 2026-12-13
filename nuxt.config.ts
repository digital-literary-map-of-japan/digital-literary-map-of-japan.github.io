import { headConfig } from "./meta.config";
import fixVitePath from "./vite-plugins/fix-vite-path.js";
import vuetify from "vite-plugin-vuetify";
import fs from "fs";
import path from "path";

import legends from "./assets/js/data.js";

const baseURL = process.env.BASE_URL || "/";
const origin = process.env.ORIGIN || "";
const appURL = origin + (baseURL === "/" ? "" : baseURL);

const publicRuntimeConfig = {
  token: "",
  siteName: headConfig.siteName,
  origin,
  baseURL,
  appURL,
  legends,
};

// ローカルJSONからスポットデータを読み込む
const loadLocalSpots = () => {
  const spotsPath = path.resolve(__dirname, "./public/data/jsonapi/node/spots.json");
  if (fs.existsSync(spotsPath)) {
    return JSON.parse(fs.readFileSync(spotsPath, "utf-8"));
  }
  return { data: [] };
};

const getRoutes: any = async () => {
  const routes: any[] = [];

  const spotsData = loadLocalSpots();

  for (const item of spotsData.data) {
    const id = item.attributes.field_id;
    if (!id) continue;
    // ベースロケール(ja)のルートのみ返す。/en/版はsitemapモジュールのi18n連携で自動生成される
    routes.push({
      loc: `/spots/${id}/`,
      lastmod: new Date().toISOString(),
    });
  }

  return routes;
};

export default defineNuxtConfig({
  devServer: {
    port: 3105,
  },
  runtimeConfig: {
    public: publicRuntimeConfig,
  },

  typescript: {
    typeCheck: false,
    strict: true,
  },

  modules: [
    "@nuxtjs/i18n",
    "nuxt-jsonld",
    "@nuxtjs/leaflet",
    "nuxt-gtag",
    "@nuxtjs/sitemap",
  ],

  gtag: {
    id: "G-587Z7D7T5S",
    loadingStrategy: "async",
  },

  sitemap: {
    exclude: ["/static/404.html", "/static/500.html"],
    defaults: {
      lastmod: new Date().toISOString(),
      changefreq: "weekly",
      priority: 0.8,
    },
    async routes() {
      return await getRoutes();
    },
  },

  i18n: {
    locales: [
      { code: "ja", language: "ja_JP", file: "ja.js" },
      { code: "en", language: "en-US", file: "en.js" },
    ],
    defaultLocale: headConfig.lang,
    trailingSlash: true,
    detectBrowserLanguage: false,
    bundle: {
      optimizeTranslationDirective: false, // 警告を解消
    },
    baseUrl: appURL,
  },

  app: {
    baseURL,
    head: {
      htmlAttrs: {
        lang: headConfig.lang,
      },
      title: headConfig.siteName,
      meta: [
        { charset: "utf-8" },
        { "http-equiv": "x-ua-compatible", content: "ie=edge" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        {
          name: "format-detection",
          content: "telephone=no, email=no, address=no",
        },
        // SEO関連
        { name: "description", content: headConfig.description },
        { name: "keywords", content: headConfig.keywords },
        // Open Graph
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: headConfig.siteName },
        { property: "og:url", content: appURL },
        { property: "og:title", content: headConfig.siteName },
        { property: "og:description", content: headConfig.description },
        { property: "og:image", content: `${appURL}${headConfig.image}` },
        { property: "og:image:width", content: headConfig.imageWidth },
        { property: "og:image:height", content: headConfig.imageHeight },
        { property: "og:image:alt", content: headConfig.imageAlt },
        { property: "og:locale", content: "ja_JP" },
        { property: "og:locale:alternate", content: "en_US" },
        // Twitter Card
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:site", content: headConfig.twitterSite },
        { name: "twitter:title", content: headConfig.siteName },
        { name: "twitter:description", content: headConfig.description },
        { name: "twitter:image", content: `${appURL}${headConfig.image}` },
      ],
    },
  },

  css: ["vuetify/lib/styles/main.sass", "@/assets/styles/main.css"],

  build: {
    transpile: ["vuetify"],
  },

  vite: {
    define: {
      "process.env.DEBUG": false,
    },
    plugins: [fixVitePath(), vuetify({ autoImport: true })],
  },

  nitro: {
    prerender: {
      crawlLinks: true,
      routes: ["/sitemap.xml"],
    },
    compressPublicAssets: true,
    minify: true,
  },

  site: {
    url: appURL,
    // trailingSlash設定を削除（Viteエラー対策）
  },

  hooks: {
    async "nitro:config"(nitroConfig: any) {
      if (nitroConfig.dev) {
        return;
      }

      const spotsData = loadLocalSpots();

      if (nitroConfig.prerender?.routes === undefined) {
        return;
      }

      nitroConfig.prerender.routes.push("/spots/table/");
      nitroConfig.prerender.routes.push("/en/spots/table/");

      spotsData.data
        .filter((mount: any) => mount.attributes.field_id)
        .map((mount: any) => {
          nitroConfig.prerender?.routes?.push(
            `/spots/${mount.attributes.field_id}/`
          );

          nitroConfig.prerender?.routes?.push(
            `/en/spots/${mount.attributes.field_id}/`
          );
        });

      // One page per poem (pages/poems/[id]), so a single poem can be linked to.
      const poemsPath = path.resolve(__dirname, "public/data/jsonapi/node/poems.json");
      if (fs.existsSync(poemsPath)) {
        const poemsData = JSON.parse(fs.readFileSync(poemsPath, "utf-8"));
        for (const poem of poemsData.data || []) {
          const pid = poem.attributes?.field_id;
          if (!pid) continue;
          nitroConfig.prerender?.routes?.push(`/poems/${pid}/`);
          nitroConfig.prerender?.routes?.push(`/en/poems/${pid}/`);
        }
      }
    },
  },

  experimental: {
    // trailingSlash設定を削除（Viteエラー対策）
  },

  compatibilityDate: "2024-07-22",
} as any);
