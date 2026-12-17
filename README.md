# SFCC Coveo Catalog Ingestion

This repository contains the SFCC cartridges used to export catalog data to Coveo through the Stream API. The maintained upstream for this ingestion-only package is intended to live in `Coveo-Turbo/sfcc-coveo-catalog-ingestion`.

## What This Repo Contains

- `bm_coveo` for Business Manager job step definitions
- `int_coveo` for server-side catalog selection, payload generation, validation, and Stream API submission
- rolling purchase enrichment support that can generate shared IMPEX snapshots and inject dynamic `ec_units_sold_<window>d` fields into product exports

The storefront sample integration that existed in the archived `coveo/SFCC-Cartridge` repository is intentionally removed from this maintained version.

## Export Behavior

- Full exports upload validated `addOrUpdate` batches through file containers and finish with `deleteolderthan`.
- Manifest-enabled delta exports scan current root products, compare them with sharded target state, and upload only changed `addOrUpdate` and `delete` operations. This detects deleted, unassigned, offline, non-searchable, and scheduled-status transitions.
- Manifest-enabled deltas support `auto`, `fast`, and `deep` reconciliation. The default `auto` mode uses fast reconciliation while a compatible deep baseline is less than 24 hours old and automatically runs deep when a baseline is missing, migrated state lacks the required signatures, the maximum age expires, or `forceDeepReconciliation=true`. `fast` performs a lightweight O(N) scan of every current root for presence, eligibility, and document ownership, but resolves complete payloads only for dirty roots; `deep` regenerates and checksums every current root while still uploading only changed operations.
- Purchase enrichment can generate a rolling Usage Analytics export, aggregate purchased units by `ec_product_id`, store a shared snapshot per `trackingId`, and let full or delta exports emit dynamic `ec_units_sold_<window>d` fields on exported `Product` items.
- Catalog structure is target-aware:
  - `product_only` is the default and emits only `Product` items; variant-backed rows merge the variant attributes into the `Product`, set `ec_product_id = permanentid = ec_sku = <variant SKU>`, omit `ec_variant_id`, and keep grouping through `ec_item_group_id = <master ID>`
  - `product_variant` preserves the current model with `Product` plus `Variant` items
- Product and variant identifiers follow the modern Coveo Commerce schema:
  - `Product` items always use `ec_product_id`
  - `Variant` items use both `ec_product_id` and `ec_variant_id` when the target runs in `product_variant`
  - `permanentid = ec_product_id` for `Product`
  - `permanentid = ec_variant_id` for `Variant`
- `language` on every item
- `ec_price` stores the base/list price.
- `ec_promo_price` stores the effective promotional price when a discounted price is active.
- `ec_category` stores every valid online category hierarchy assigned to the exported product. Variant-backed product exports include the union of the variant and master assignments, deduplicated into a single hierarchical field value.
- `ec_primary_category` stores only the effective primary category hierarchy for the exported product.
- `ec_images` contains the first configured gallery image view type array, defaulting to `large` then `medium`.
- `ec_thumbnails` contains the first configured thumbnail image view type array, defaulting to `medium` then `large`.
- `ec_item_group_id` is populated on every exported `Product`; standalone products use their own `ec_product_id`, while grouped products use their shared parent group identifier.
- Export scope is target-aware:
  - legacy mode uses site preferences when no export targets exist
  - target mode uses `CoveoCatalogExportTarget` custom objects for `locale`, `language`, `coveoSourceId`, optional `alternateLocales`, optional `catalogId`, optional `catalogStructureMode`, optional `productEligibilityMode`, optional `mappingProfileId`, and per-target `lastSync`
  - jobs accept an optional `targetId`; if multiple targets exist and no `targetId` is provided, the job fails fast
- Product eligibility is target-aware:
  - `legacy` is the compatibility default and preserves the historical full/delta selection behavior
  - `all` consistently exports all assigned standalone products and master variants
  - `online_and_searchable` exports standalone products that are effectively online and searchable; mastered variants must be online and searchable and belong to an online master
  - `all` and `online_and_searchable` maintain versioned, SHA-256-checked manifest shards under `IMPEX/src/coveo/state/catalog-export/`
  - a successful full export creates the initial manifest; later deltas remove documents for products that disappear or become ineligible
- Extra mapped fields can be configured in Business Manager:
  - built-in mappings still emit `ec_name`
  - optional mapping profiles add extra fields without code changes
  - configured mappings are additive only and cannot override reserved export fields
- Export targets can emit searchable alternate-language built-ins:
  - `alternateLocales` accepts comma-, semicolon-, or newline-separated SFCC locales such as `fr_CA,de_DE`
  - each locale adds `ec_name_<language>`, `ec_description_<language>`, and `ec_shortdesc_<language>` to Product items
  - separate Variant items receive `ec_name_<language>` only, matching the primary Variant schema
  - alternate values use normal SFCC locale fallback while the item's primary `language`, URL, price, category, and eligibility context remain unchanged
  - each alternate adds up to three text fields per Product and one per separate Variant, increasing payload generation work, Stream payload size, and Coveo index size proportionally

## Local Verification

Run the targeted unit tests for the export and validation logic:

```sh
./node_modules/.bin/mocha 'test/unit/**/*.js'
```

These tests cover:

- target resolution and legacy fallback behavior
- grouped product and variant identifier generation
- absence of legacy `ec_productid`
- required `permanentid` and `language` behavior
- image gallery and thumbnail arrays
- delta baseline behavior
- online/searchable master and variant eligibility
- sharded manifest promotion, locking, and recovery
- delta add/update/delete reconciliation
- catalog-scoped target selection
- full export ordering id and `deleteolderthan` flow

## Deployment Notes

- Upload only `bm_coveo` and `int_coveo`.
- Import [`metadata/metadata.zip`](metadata/metadata.zip).
- Configure `int.coveo.api.cred` with the real Push API URL and secret.
- Configure `int.coveo.platform.api.cred` with a Coveo Platform API key that can support Coveo field creation and Merchandising Hub listing-page updates.
- Configure `int.coveo.ua.read.api.cred` with a Usage Analytics Read API key that can create and download exports.
- Allow outbound connections for both the configured Coveo Push API host and the S3 host returned by file-container `uploadUri` values, such as `https://coveo-nprod-customerdata.s3.amazonaws.com`.
- Allow outbound connections to `https://platform.cloud.coveo.com` if you want to use the platform field creation job.
- Allow outbound connections to the configured Usage Analytics Read API host if you want to use the purchase enrichment job.
- Put `bm_coveo:int_coveo` on the Business Manager site cartridge path.
- Put at least `int_coveo` on each export site cartridge path. Using `bm_coveo:int_coveo` on both the Business Manager site and the export site is the simplest setup.
- Set the site-level `coveoOrganizationId`.
- Keep using site-level `coveoSourceId` and `coveoCatalogLastSync` only for the legacy single-target fallback.
- If a catalog uses non-default SFCC image view types, optionally set `coveoProductImageViewTypes` and `coveoProductThumbnailViewTypes` on the site as ordered comma-separated fallback lists, for example `large,medium,original` and `medium,large,original`.
- For multi-locale or market-specific exports, create one `CoveoCatalogExportTarget` custom object per target, optionally set `alternateLocales` for lexical cross-language matching, use the default `product_only` mode or switch `catalogStructureMode` to `product_variant`, and select `productEligibilityMode=online_and_searchable` when Coveo must mirror storefront visibility. The exact Business Manager steps are documented in [`documentation/sandbox-setup.md`](documentation/sandbox-setup.md).
- Confirm with the product owner that lexical cross-language matching is desired before enabling `alternateLocales`; it makes text from another locale searchable but does not translate queries or manage bilingual synonyms.
- Assign a distinct Coveo source to every export target. Full reconciliation is source-wide, and manifest-enabled runs enforce one target owner per source.
- If you need extra catalog fields beyond the built-in export payload, create a `CoveoCatalogFieldMappingProfile`, add `CoveoCatalogFieldMapping` rows under that profile, and assign the profile on the target `mappingProfileId`. For larger mapping sets, you can also load the profile and rows from JSON with the `coveoFieldMappingImport` job described in [`documentation/sandbox-setup.md`](documentation/sandbox-setup.md).
- Run `coveoPlatformFieldCreate` with a mapping `sourceFile` to create configured mapping fields, or leave `sourceFile` blank and provide `targetId` to create that target's searchable alternate-language fields. The optional `coveoField` block on mappings can set their initial field type and options.
- To maintain best-seller sort fields from Coveo Usage Analytics purchase events, run `coveoPurchaseEnrichmentSync` per target. The job creates or reuses a rolling export for one `trackingId`, stores a shared snapshot in IMPEX, and writes target-specific mapped or skipped reports. Subsequent full exports emit `ec_units_sold_<window>d` values for every product, and delta exports also include products whose units-sold values changed in the snapshot state.
- Purchase enrichment downloads and parses Usage Analytics exports as IMPEX-backed streams, writes generation-specific count files, and atomically promotes their metadata. Snapshot and target-state readers/writers are serialized by a `trackingId` lock under `IMPEX/src/coveo/state/purchase-enrichment/`; do not remove an active lock or its referenced count generation. If an interrupted instance leaves a stale lock, remove it only after confirming that no purchase sync or catalog export is using that tracking ID.
- To upload a field-mapping JSON file to IMPEX with the credentials in `dw.json`, run `npm run uploadFieldMappingsJson -- documentation/examples/default-commerce-fields.sample.json`.
- To inspect which catalog attributes are actually populated before you build mappings, run the `coveoCatalogAttributeAudit` job described in [`documentation/sandbox-setup.md`](documentation/sandbox-setup.md).
- To sync CMH listing pages, set the target's `coveoTrackingId`, `coveoCountry`, `coveoCurrency`, `storefrontBaseUrl`, and `listingUrlSource`, then run `coveoListingPagesSync`. If you need existing brand landing page URLs to keep resolving to `Brands|...` category pages, also set `listingBrandUrlTemplate` as an optional legacy URL alias.
- Prefer `listingUrlSource=category_id` when the storefront sends the catalog category ID as the listing key rather than a storefront URL. The job then registers exactly one pattern per category, `/c/<categoryId>`, with no host, no trailing slash, no encoding and no locale segment. `context.view.url` is only the lookup key the Commerce API matches as an exact string; it never fetches it, so the key does not need to be a real page. Locale is not in the key because `language`, `country` and `currency` travel as their own Commerce API payload fields, so one key serves every locale of a category, each through its own page rule carrying that locale's `ec_category` value. This mode ignores `storefrontBaseUrl`, `listingSlugAmpersandToken` and `listingBrandUrlTemplate`, and it is immune to SEO URL rule and category slug changes. Set `listingCategoryUrlTemplate` to something containing `{categoryId}` only if you need a prefix other than `/c/`; a template without that placeholder is ignored so a slug-mode template cannot be rendered as a key by mistake.
- The storefront and the job must agree on both the key and the tracking ID. A listing page is registered under one `trackingId`, so a `/c/<categoryId>` key resolves only on a tracking ID whose pages use that key. A mismatched `coveoTrackingId` does not error: the Commerce API answers normally from a different catalog.
- Prefer `listingUrlSource=platform` for storefronts whose category pages are `Search-Show` with a `cgid`. The job then derives each listing path from `dw/web/URLUtils` under the target locale, so the locale segment, slug rules, character replacements, merchant-authored category `pageURL` overrides, and the trailing slash all come from the instance's own URL rules and cannot drift from the URL the storefront sends as `context.view.url`. `listingCategoryUrlTemplate` and `listingSlugAmpersandToken` are ignored in this mode, except as a per-category fallback when SFCC returns no URL (the job logs a warning for each fallback).
- In `platform` mode only the scheme and host of `storefrontBaseUrl` are used; any path on it is ignored. `URLUtils` already returns the complete site-relative path, including the `/s/<siteID>` site path segment SFCC emits when no hostname alias maps it away. A `storefrontBaseUrl` of `https://host/s/CA` therefore yields `https://host/s/CA/<category path>/`, not a duplicated `/s/CA/s/CA/`. In `template` mode a path on `storefrontBaseUrl` is still honored, because there the template supplies only the part after it.
- The storefront sends an absolute `context.view.url` when it builds the view URL with `URLUtils.abs`, which takes the protocol and host from the current request. Only the absolute pattern is matched in production, so `storefrontBaseUrl` must resolve to the same host the storefront serves. If the site answers on more than one hostname, register each one.
- `listingUrlSource` defaults to `template`, which keeps the pre-existing `listingCategoryUrlTemplate` plus `slugify()` behavior so upgrades do not change generated URLs. Switching an existing target to `platform` replaces the URL patterns on pages that are matched by name, so it updates those pages rather than creating duplicates; re-verify in CMH after the first run.
- In `template` mode the template must reproduce the storefront's real path exactly, because the Commerce API does not normalize it. The trailing slash is significant: `/shop-by-pet/dog/food/dry/` and `/shop-by-pet/dog/food/dry` are different pages, and only the form the storefront emits resolves. The locale segment is equally literal: a template of `/en-CA/{categorySlugPath}/` on a storefront whose SEO URLs carry no locale segment produces listing pages that nothing can reach. `slugify()` also cannot reproduce SFCC SEO slugs that keep `&`, `'`, or `,` as percent-encoded characters, which is the main reason to use `platform` instead.
- Run a full export after enabling a manifest-backed eligibility mode and after changing target scope, locale, alternate locales, source, structure, eligibility, or mapping profile. Delta fails fast when its active manifest fingerprint is incompatible.
- Fast deltas refresh translated fields when the product or variant timestamp changes. Run a forced deep reconciliation after translation imports that do not update those timestamps.
- For manifest-enabled targets, schedule the default `auto` delta every 5–15 minutes when runtime stays below the interval, and retain a periodic deep reconciliation (daily is recommended with the default `maxDeepReconciliationAgeHours=24`). Fast runs immediately reconcile changes visible in the lightweight product scan, but price-book, promotion, or category changes can remain stale until a requested or age-triggered deep run.
- Set `forceDeepReconciliation=true` on the delta step invoked after price, promotion, or category import chains so those external dependencies are refreshed immediately. The override applies to that run and is preferable to waiting for the 24-hour bounded-staleness safety net.
- After deploying fast reconciliation over an older manifest, leave `reconciliationMode=auto`; the first delta detects missing signatures and seeds them with a migration deep run. End-of-run logs summarize the selected mode and reason, scanned/carried/generated/removed roots, dirty reasons, operation counts, phase durations, and deep-baseline age. Use that summary to investigate unexpected deep selection, generated-root counts, stale dependencies, or schedules that overlap the source lock.
- Keep `IMPEX/src/coveo/state/catalog-export/` available to all job executions. Do not delete active manifest, source-ownership, or lock files while a job is running.
- Stream updates are asynchronous after API acceptance. Validate the first full export and major policy changes in Coveo before relying on subsequent delta schedules.

See [`documentation/sandbox-setup.md`](documentation/sandbox-setup.md) for the full ingestion setup and validation flow.

## License

Copyright 2026 Coveo Solutions Inc. Licensed under the [Apache License, Version 2.0](LICENSE).
