<script setup lang="ts">
// One page per poem, so that other projects can link to a single poem (and the RDF has a URI that opens).
// Built from the same local JSON as the spot pages; the spot page and its poem dialog are unchanged.
import type { ResourceObject } from "~/types/jsonapi";

const { fetchPoems, fetchSpot, fetchDocumentsByIds, fetchTranslationsByIds } = useLocalData();
const { t } = useI18n();
const localePath = useLocalePath();
const route = useRoute();
const id = route.params.id as string;

const poems = await fetchPoems();
const poem: ResourceObject | undefined = poems?.data?.find((p: any) => p.attributes?.field_id === id);
if (!poem) {
  throw createError({ statusCode: 404, statusMessage: "Page not found", fatal: true });
}
const attributes = poem.attributes || {};

const spotId = (poem.relationships?.field_spot?.data as any)?.id as string | undefined;
const spot = spotId ? await fetchSpot(spotId) : null;
const docId = (poem.relationships?.field_document?.data as any)?.id as string | undefined;
const docs = docId ? await fetchDocumentsByIds([docId]) : { data: [] };
const doc = docs?.data?.[0];
const translations = await fetchTranslationsByIds([poem.id], "poems");
const translation = (translations?.data?.[0] ?? null) as ResourceObject | null;

const spotName = spot?.attributes?.title || "";
const title = [attributes.field_document_numbering, spotName].filter(Boolean).join(" / ");

const bh = [
  { title: t("top"), disabled: false, to: localePath({ name: "index" }) },
  { title: t("spots"), disabled: false, to: localePath({ name: "spots" }) },
  ...(spot
    ? [{ title: `${spotName} / ${spot.attributes?.field_spot_name_romaji || ""}`, disabled: false, to: localePath(`/spots/${spotId}/?layout=poems`) }]
    : []),
  { title: attributes.field_document_numbering || id, disabled: false },
];

const { setPageMeta, setBreadcrumbJsonLd } = useSeo();
setPageMeta({
  title,
  description: [attributes.field_kotobagaki, attributes.field_text].filter(Boolean).join(" ").substring(0, 120),
});
setBreadcrumbJsonLd(bh);
useHead({
  link: [{ rel: "alternate", type: "text/turtle", href: "/downloads/dlm-dataset.ttl" }],
});
</script>
<template>
  <LayoutsCommon :title="title" :items="bh">
    <v-card variant="flat">
      <v-card-text>
        <v-row dense v-if="doc">
          <v-col cols="12">
            <PagesSpotsLabel :field="{ title: t('Document'), value: 'document' }"></PagesSpotsLabel>
            {{ doc.attributes?.title }}
          </v-col>
        </v-row>
        <v-row dense v-if="spot">
          <v-col cols="12">
            <PagesSpotsLabel :field="{ title: t('spots'), value: 'spot' }"></PagesSpotsLabel>
            <NuxtLink :to="localePath(`/spots/${spotId}/?layout=poems`)">{{ spotName }}</NuxtLink>
          </v-col>
        </v-row>
      </v-card-text>
      <PagesSpotsPoemsDialog :item="poem" :translation="translation"></PagesSpotsPoemsDialog>
      <v-card-text class="text-caption">
        ID: {{ id }} ・ <a href="/downloads/dlm-dataset.ttl">RDF (Turtle)</a>
      </v-card-text>
    </v-card>
    <v-row class="my-4">
      <v-col>
        <CommonBtnBack type="spots" />
      </v-col>
    </v-row>
  </LayoutsCommon>
</template>
