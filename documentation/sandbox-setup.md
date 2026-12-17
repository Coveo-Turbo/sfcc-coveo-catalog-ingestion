# SFCC Sandbox Setup for Coveo Catalog Ingestion

This repo documents how to upload and configure the ingestion-only cartridges from `sfcc-coveo-catalog-ingestion` in an SFCC sandbox with `sgmf-scripts`.

Use the sections below in order for a first-time setup. If the cartridges and metadata are already installed, you can jump directly to the export-target and field-mapping sections.

![SFCC catalog ingestion jobs and process flow](infographics/sfcc-catalog-ingestion-jobs-v2.png)

Use the process map above as a visual companion for this guide:

- sections 1 through 7 cover first-time setup
- sections 7C through 7E cover optional helper jobs for mappings and catalog analysis
- sections 8 and 9 cover first export validation and operational handoff

## Setup at a glance

| Step | Where you work | Outcome |
| --- | --- | --- |
| 1 through 2 | local machine | cartridges are validated and uploaded |
| 3 through 6b | Business Manager admin areas | metadata, services, code version, and outbound access are ready |
| 7 through 7E | site configuration and custom objects | targets, mappings, and optional helper jobs are configured |
| 8 through 9 | Coveo plus Business Manager jobs | first full export is validated and ready for delta runs |

## 1. Local prerequisites

- Node.js and npm installed locally
- repo dependencies installed with `npm install`
- a valid `dw.json` at the repo root
- Business Manager access that can:
  - upload code
  - activate code versions
  - import site metadata
  - edit site preferences
  - configure services
  - run jobs

`dw.json` is intentionally ignored from git in this repo. Start from the checked-in template:

```sh
cp dw.example.json dw.json
```

## 2. Upload the cartridges

Before uploading, run the export-focused unit tests locally:

```sh
./node_modules/.bin/mocha 'test/unit/**/*.js'
```

From the repo root:

```sh
npm run uploadCartridge
```

This uploads:

- `int_coveo`
- `bm_coveo`

What success looks like:

- the upload completes without a WebDAV or authentication error
- the sandbox receives the code version configured in `dw.json`

## 3. Import the Business Manager metadata

Business Manager path: `Administration > Site Development > Site Import & Export`

In Business Manager, import `metadata/metadata.zip`.

This archive creates:

- custom site preferences for ingestion
- the custom object types used for export targets and field mappings
- the `int.coveo.http.api` and `int.coveo.platform.http.api` service definitions
- the product export jobs

The tracked `metadata/metadata` folder is the source used to build `metadata/metadata.zip`, so it stays in source control on purpose.

What to verify before moving on:

- the import completed successfully
- the jobs appear under `Administration > Operations > Jobs`
- the service definitions appear under `Administration > Operations > Services`
- the custom object types appear under `Administration > Site Development > Custom Object Types`

## 4. Assign the cartridge path

You need cartridge-path updates in two places:

- on the Business Manager site, so the custom job step types are available
- on each export site, so wildcard script resolution like `require('*/cartridge/...')` can find `int_coveo` when the job runs in that site context

Recommended setup:

`bm_coveo:int_coveo`

Business Manager area: the site settings page for the Business Manager site and for each export site.

Apply it like this:

1. On the Business Manager site cartridge path, put `bm_coveo:int_coveo` at the beginning.
2. On each export site cartridge path, put at least `int_coveo` at the beginning.

Using `bm_coveo:int_coveo` on both the Business Manager site and the export site is acceptable and is the simplest option.

## 5. Activate the uploaded code version

After the upload, activate the same code version configured in `dw.json`.

This step is important because the custom job step types are defined in:

- `cartridges/bm_coveo/steptypes.json`

What success looks like:

- the active code version matches `dw.json`
- `coveoProductExportFull`, `coveoProductExportDelta`, and the optional helper jobs are visible in Business Manager

## 6. Configure the Coveo service credential

Business Manager path: `Administration > Operations > Services`

The metadata imports this service:

- service ID: `int.coveo.http.api`
- credential ID: `int.coveo.api.cred`

Verify that the service, profile, and credential exist in Business Manager and that the credential points to the correct regional Coveo Push API host for your organization.

The imported default base URL is:

`https://api.cloud.coveo.com/push/v1/organizations/`

Use the credential password to store the Coveo Push API key used for Stream API updates.

## 6a. Configure the Coveo Platform Field API credential

Business Manager path: `Administration > Operations > Services`

If you want SFCC to create missing Coveo fields directly from your mapping JSON, also configure:

- service ID: `int.coveo.platform.http.api`
- credential ID: `int.coveo.platform.api.cred`

The imported default base URL is:

`https://platform.cloud.coveo.com/rest/organizations/`

Use the credential password to store a Coveo Platform API key that grants:

- `Organization > Edit`
- `Fields > Edit`

## 6b. Allow outbound connections

Business Manager path: `Administration > Operations > Services > Outbound Connections`

The Stream file-container flow uses more than one outbound host:

- the Coveo Push API host configured on `int.coveo.api.cred`
- the S3 upload host returned by the file-container `uploadUri`

In Business Manager under `Administration > Operations > Services > Outbound Connections`, allow:

- the regional Coveo Push API host you configured on the service credential
- the S3 upload host used by Coveo file containers, for example `https://coveo-nprod-customerdata.s3.amazonaws.com`

If the `uploadUri` returned by Coveo uses a different S3 host for your environment or region, allow that exact host as well.

If you plan to use the platform field creation job, also allow:

- `https://platform.cloud.coveo.com`

## 7. Configure the Coveo site preferences

Business Manager path: `Merchant Tools > Site Preferences > Custom Preferences`

The metadata creates a site preference group named `Coveo Catalog Ingestion`.

Always set the following value on the actual site you want to export:

- `coveoOrganizationId`

If you are staying on the legacy single-target model, also set:

- `coveoSourceId`
- `coveoCatalogLastSync`

Optional image fallbacks:

- `coveoProductImagePlaceholderUrl`
- `coveoProductThumbnailPlaceholderUrl`
- `coveoProductImageViewTypes`
- `coveoProductThumbnailViewTypes`

Use absolute `https://...` URLs for those placeholder preferences. The export uses real catalog media first, falls back to the other view type when available, and only emits the placeholder when no usable image is available for that field. If `coveoProductThumbnailPlaceholderUrl` is empty, thumbnails reuse `coveoProductImagePlaceholderUrl`.

Use the optional view-type preferences when a catalog does not use the cartridge defaults. The values are ordered comma-separated SFCC view types:

- `coveoProductImageViewTypes` defaults to `large,medium`
- `coveoProductThumbnailViewTypes` defaults to `medium,large`

For catalogs that only assign images under `original`, a practical configuration is:

- `coveoProductImageViewTypes = large,medium,original`
- `coveoProductThumbnailViewTypes = medium,large,original`

If you are using multi-target exports, create one `CoveoCatalogExportTarget` custom object per locale or market instead of relying on the site-level `coveoSourceId` and `coveoCatalogLastSync`.

Leave the imported sample values only as placeholders. Override them with your real Coveo organization and source values before running an export.

Each `CoveoCatalogExportTarget` should define:

- `targetId`
- `siteId`
- `locale`
- `language`
- optional `alternateLocales`
- `coveoSourceId`
- optional `catalogId`
- optional `catalogStructureMode`
- optional `productEligibilityMode`
- optional `mappingProfileId`
- `enabled`
- per-target `lastSync`
- optional `label` or `notes`

## 7A. Create export targets in Business Manager

Business Manager area: switch to the export site, then use the custom object editor for `CoveoCatalogExportTarget`.

![Catalog structure mode choices for each export target](infographics/catalog-structure-mode-infographic.png)

Use the visual above when deciding whether a target should keep the legacy `product_variant` shape or move to the default `product_only` shape.

Multi-target export setup involves three things:

1. Import the latest metadata so the `CoveoCatalogExportTarget` custom object type exists.
2. Create one custom object instance per export target for the current site.
3. Run the full or delta job with the matching `targetId` when you want a specific target.

In practice, an export target is just a Business Manager custom object record that tells the job:

- which site it belongs to
- which SFCC locale to use
- which Coveo `language` value to emit
- which Coveo source to push to
- optionally which catalog to scope to
- whether the target keeps `Product` plus `Variant` rows or consolidates everything into `Product` rows only
- whether Coveo retains all assigned products or only products visible to storefront shoppers

Quick decision guide:

| `catalogStructureMode` | Choose it when | Export shape |
| --- | --- | --- |
| `product_only` | you want one exported `Product` row per sellable SKU and no separate `Variant` rows | `Product` only |
| `product_variant` | you want to preserve the current split model with separate variant records | `Product` plus `Variant` |

Use this Business Manager flow:

1. Import [`metadata/metadata.zip`](../metadata/metadata.zip) from `Administration > Site Development > Site Import & Export`.
2. Confirm the custom object type exists under `Administration > Site Development > Custom Object Types`.
3. Look for `CoveoCatalogExportTarget`. If it is missing, re-import the metadata or create the type manually from [`metadata/metadata/meta/custom-objecttype-definitions.xml`](../metadata/metadata/meta/custom-objecttype-definitions.xml).
4. Switch the Business Manager site selector to the site you want to export.
5. Open the custom object editor. In most Business Manager setups this is under `Merchant Tools > Site Preferences > Custom Objects` or `Merchant Tools > Site Development > Custom Object Editor`.
6. Create a new object of type `CoveoCatalogExportTarget`.
7. Set the object key to the value you want to use as `targetId`, for example `refarch-en-ca`.
8. Fill the remaining attributes on the object.

Use these values when creating the object:

- `targetId`: unique key for the target, shown in Business Manager as the required unique ID, and the value you will pass to the job
- `siteId`: exact SFCC site ID, for example `RefArch`
- `locale`: exact SFCC locale ID, for example `en_CA` or `fr_CA`
- `language`: language sent to Coveo, for example `en` or `fr`
- `alternateLocales`: optional comma-, semicolon-, or newline-separated SFCC locales whose localized name and descriptions should be searchable in this target; for example, use `fr_CA` on an English Canadian target and `en_CA` on a French Canadian target
- `coveoSourceId`: destination Coveo source for this locale or market
- `catalogId`: leave empty for shared-catalog mode; set it only when this target must export a specific catalog
- `catalogStructureMode`: leave empty or set `product_only` to emit only `Product` rows and tie `ec_product_id = permanentid = ec_sku` to the variant SKU; set `product_variant` when you want the current `Product` plus `Variant` export
- `productEligibilityMode`: use `legacy` for compatibility, `all` to export every assigned product, or `online_and_searchable` to require standalone products and mastered variants to be effectively online and searchable; mastered variants must belong to an online master
- `mappingProfileId`: leave empty to keep the built-in mapped fields only; set it when this target should add a configurable mapping profile
- `enabled`: set to `true`
- `lastSync`: leave empty before the first successful full export
- `label`: optional human-friendly display name
- `notes`: optional operator notes

Create one object per target. Typical examples:

- shared catalog with two locales:
  - `refarch-en-ca` with `locale=en_CA`, `language=en`, `alternateLocales=fr_CA`, source A
  - `refarch-fr-ca` with `locale=fr_CA`, `language=fr`, `alternateLocales=en_CA`, source B
- different catalogs per market:
  - `refarch-en-us` with `locale=en_US`, `language=en`, `catalogId=us-catalog`, source A
  - `refarch-fr-ca` with `locale=fr_CA`, `language=fr`, `catalogId=ca-fr-catalog`, source B

After the objects exist, run the jobs like this:

1. Open `Administration > Operations > Jobs`.
2. Open `coveoProductExportFull` for the first sync or `coveoProductExportDelta` for later syncs.
3. Set the step parameter `targetId` to the object key you created, for example `refarch-fr-ca`.
4. Run the job.

Important behavior:

- if no export targets exist, the jobs use the legacy site-level `coveoSourceId` and `coveoCatalogLastSync`
- if one target exists for the site, the jobs can resolve it automatically
- if multiple targets exist for the site, pass `targetId` explicitly or the job fails with a configuration error
- each target maintains its own `lastSync`, so delta runs stay isolated per locale or market
- each target must use a distinct `coveoSourceId`; full reconciliation uses source-wide `deleteolderthan`, and manifest state prevents a second target from claiming the same source
- `all` and `online_and_searchable` create sharded state under `IMPEX/src/coveo/state/catalog-export/`; do not remove these files between full and delta runs
- changing catalog scope, locale, alternate locales, source, structure mode, eligibility mode, or mapping profile requires another successful full export before delta

Alternate-language behavior:

- each configured alternate locale emits `ec_name_<language>`, `ec_description_<language>`, and `ec_shortdesc_<language>` on Product items
- separate Variant items receive only `ec_name_<language>`, matching the primary Variant schema
- values use normal SFCC locale fallback; empty resolved values are omitted
- the item's primary `language`, URL, price, category, mappings, and eligibility context stay tied to the target locale
- locales that resolve to the primary language or duplicate another alternate language suffix are rejected
- translated content participates in manifest payload checksums; run a forced deep delta after translation imports that do not update product or variant timestamps
- each alternate adds up to three text fields per Product and one name field per separate Variant, so payload generation work, Stream payload size, and Coveo index size grow with every configured locale
- confirm that lexical cross-language matching is the expected product behavior before enabling this option; it does not translate queries or create bilingual synonyms

Eligibility details:

- `online_and_searchable` uses effective online status, including `onlineFrom` and `onlineTo`
- standalone products must be online and searchable
- masters must be online; master searchability isn't an eligibility input because mastered variants own searchability
- variants must be online and searchable and must belong to an eligible master
- variation groups are not exported as standalone products
- inventory, ATS, orderability, price, and offline category assignment are not eligibility inputs

## 7B. Create configurable field mappings in Business Manager

Business Manager area: switch to the export site, then use the custom object editor for `CoveoCatalogFieldMappingProfile` and `CoveoCatalogFieldMapping`.

Use this step only when you need extra exported fields beyond the built-in payload.

The export always keeps the built-in item schema and built-in mapped fields:

- built-in payload fields like `documentId`, `permanentid`, `ec_product_id`, `language`, and `objecttype`
- reserved field `ec_variant_id`, emitted only when the target runs in `product_variant`
- built-in mapped field `ec_name`

Configurable mappings are additive only. They can add fields such as `ec_material`, `ec_collection`, or `ec_department`, but they cannot override reserved export fields.

When a target uses `product_only`, consolidated variant-backed `Product` rows still receive the union of `Product`, `Variant`, and `Both` mappings so existing variant-specific rows keep working.

Use this Business Manager flow:

1. Confirm the custom object types `CoveoCatalogFieldMappingProfile` and `CoveoCatalogFieldMapping` exist under `Administration > Site Development > Custom Object Types`.
2. Switch the site selector to the site you want to export.
3. Open the custom object editor.
4. Create a new object of type `CoveoCatalogFieldMappingProfile`.
5. Set the unique ID to the profile key you want to use, for example `default-commerce-fields`.
6. Fill the profile attributes:
   - `profileId`: the same unique ID, for example `default-commerce-fields`
   - `siteId`: exact SFCC site ID, for example `RefArch`
   - `enabled`: set to `true`
   - `label`: optional display label
   - `notes`: optional operator notes
7. Create one `CoveoCatalogFieldMapping` object per mapping row that belongs to that profile.

Each mapping row should define:

- `mappingId`: unique key for the row, for example `material`
- `siteId`: exact SFCC site ID
- `profileId`: the owning profile ID, for example `default-commerce-fields`
- `enabled`: set to `true`
- `sortOrder`: optional numeric-like string such as `10`, `20`, `30`
- `appliesTo`: one of `Product`, `Variant`, or `Both`
- `sourceObject`: one of `product`, `masterProduct`, or `primaryCategory`
- `sourceScope`: `system` or `custom`
- `sourceAttributeId`: the attribute ID to read from that source
- `targetField`: the Coveo field to emit when a value resolves
- `valueMode`: one of `raw`, `displayValue`, or `displayValueArray`

Supported source patterns in this phase:

- `product`
  - current exported product or variant object
- `masterProduct`
  - current variant's master product when present
- `primaryCategory`
  - the effective primary category for the exported item

Typical examples:

- product custom material:
  - `appliesTo=Both`
  - `sourceObject=product`
  - `sourceScope=custom`
  - `sourceAttributeId=material`
  - `targetField=ec_material`
  - `valueMode=raw`
- master-product collection:
  - `appliesTo=Variant`
  - `sourceObject=masterProduct`
  - `sourceScope=custom`
  - `sourceAttributeId=collection`
  - `targetField=ec_collection`
  - `valueMode=raw`
- category department code:
  - `appliesTo=Both`
  - `sourceObject=primaryCategory`
  - `sourceScope=custom`
  - `sourceAttributeId=departmentCode`
  - `targetField=ec_department`
  - `valueMode=raw`

After the profile and mapping rows exist:

1. Open the `CoveoCatalogExportTarget` object that should use them.
2. Set `mappingProfileId` to the profile key, for example `default-commerce-fields`.
3. Save the target.
4. Run `coveoProductExportFull` for that target and inspect the output JSON.

Recommended starter profile:

- profile:
  - `profileId=default-commerce-fields`
  - `siteId=<your site ID>`
  - `enabled=true`
- optional starter mappings:
  - `mappingId=gender`
  - `profileId=default-commerce-fields`
  - `siteId=<your site ID>`
  - `appliesTo=Both`
  - `sourceObject=primaryCategory`
  - `sourceScope=custom`
  - `sourceAttributeId=sizeChartID`
  - `targetField=gender`
  - `valueMode=raw`
  - `enabled=true`
  - `sortOrder=10`
  - `mappingId=material`
  - `profileId=default-commerce-fields`
  - `siteId=<your site ID>`
  - `appliesTo=Both`
  - `sourceObject=product`
  - `sourceScope=custom`
  - `sourceAttributeId=material`
  - `targetField=ec_material`
  - `valueMode=raw`
  - `enabled=true`
  - `sortOrder=20`
  - `mappingId=collection`
  - `profileId=default-commerce-fields`
  - `siteId=<your site ID>`
  - `appliesTo=Variant`
  - `sourceObject=masterProduct`
  - `sourceScope=custom`
  - `sourceAttributeId=collection`
  - `targetField=ec_collection`
  - `valueMode=raw`
  - `enabled=true`
  - `sortOrder=30`

Use this starter profile only as a template. Do not create these rows unless the referenced attributes actually exist in your SFCC catalog model.

Important behavior:

- leaving `mappingProfileId` empty keeps the built-in export behavior only
- if `mappingProfileId` points to a missing or disabled profile, the job fails before export starts
- only enabled mapping rows for the current site and selected profile are applied
- duplicate `targetField` values in one profile are rejected
- reserved export fields cannot be overridden from configuration

## 7C. Bulk import field mappings from JSON

Business Manager path: `Administration > Operations > Jobs`

Use this option when you have many mapping rows and do not want to create them one by one in the Custom Object Editor.

The cartridge now includes a task-oriented job step named `custom.coveo.coveoFieldMappingImport` and a sample job `coveoFieldMappingImport`. The step reads a JSON file from IMPEX, upserts one `CoveoCatalogFieldMappingProfile`, upserts the listed `CoveoCatalogFieldMapping` rows, and can optionally delete existing rows for that same profile that are not present in the file.

Recommended flow:

1. Copy [`examples/default-commerce-fields.sample.json`](examples/default-commerce-fields.sample.json) and adapt it to your site and attributes.
2. Upload the JSON file to WebDAV under IMPEX, for example `/src/coveo/config/field-mappings/default-commerce-fields.json`.
   You can do that from the repo root with:

```sh
npm run uploadFieldMappingsJson -- documentation/examples/default-commerce-fields.sample.json --remote-name default-commerce-fields.json
```

3. Open `Administration > Operations > Jobs`.
4. Open `coveoFieldMappingImport`.
5. Set `sourceFile` to the IMPEX-relative JSON path.
6. Set `replaceExistingMappings` to `true` only when the JSON file should be the full source of truth for that profile.
7. Run the job.

The JSON file format is:

```json
{
  "profile": {
    "profileId": "default-commerce-fields",
    "siteId": "RefArch",
    "enabled": true,
    "label": "Default commerce fields",
    "notes": "Optional operator notes"
  },
  "mappings": [
    {
      "mappingId": "material",
      "appliesTo": "Both",
      "sourceObject": "product",
      "sourceScope": "custom",
      "sourceAttributeId": "material",
      "targetField": "ec_material",
      "valueMode": "raw",
      "coveoField": {
        "facet": true,
        "useCacheForNestedQuery": true
      },
      "enabled": true,
      "sortOrder": "10"
    }
  ]
}
```

Notes about the format:

- `profile.profileId` is required.
- `profile.siteId` should match the site context where you run the job.
- each mapping can omit `siteId` and `profileId`; the importer defaults them from `profile`
- each mapping can also define an optional `coveoField` object if the same JSON should create the matching Coveo field in the platform
- `replaceExistingMappings=false` means only listed rows are upserted and other rows stay in place
- `replaceExistingMappings=true` means rows for the same `siteId` and `profileId` that are not in the file are deleted
- enabled rows are validated with the same runtime rules as the export job, so unsupported values, duplicate `targetField` values, or attempts to target reserved fields still fail the import
- disabled rows are stored but are ignored by export until enabled

After the import succeeds:

1. Open the `CoveoCatalogExportTarget` object that should use the mappings.
2. Set `mappingProfileId` to the imported `profileId`.
3. Run `coveoProductExportFull` for that target and inspect the output JSON.

## 7D. Create matching Coveo platform fields from the same JSON

Business Manager path: `Administration > Operations > Jobs`

Use this step when you want SFCC to ensure the target Coveo organization already contains the fields referenced by your mapping `targetField` values.

The cartridge includes a task-oriented job step named `custom.coveo.coveoPlatformFieldCreate` and a sample job `coveoPlatformFieldCreate`. The step supports either a mapping JSON `sourceFile`, creating one Coveo field per enabled mapping `targetField`, or a `targetId`, creating the searchable built-in fields required by that target's `alternateLocales`. Leave `sourceFile` blank when using `targetId`.

Important behavior:

- the job uses the site preference `coveoOrganizationId`
- the job uses the `int.coveo.platform.api.cred` credential, not the Push API credential
- the field name is always the mapping `targetField`
- target-derived alternate fields are `ec_name_<language>`, `ec_description_<language>`, and `ec_shortdesc_<language>` and explicitly set `includeInQuery=true` and `includeInResults=true`
- if the JSON omits `coveoField`, the job creates a conservative default `STRING` field with `includeInQuery=true` and `includeInResults=true`
- if `valueMode=displayValueArray`, the job also defaults `multiValueFacet=true`
- if the field already exists, the Coveo batch create API treats that request idempotently
- the job is meant to create missing fields, not to fully manage later field option changes

The optional `coveoField` object can set the initial Platform Field API properties for a mapping, for example:

```json
{
  "mappingId": "animal-type",
  "targetField": "ec_animal_type",
  "valueMode": "displayValue",
  "coveoField": {
    "facet": true,
    "useCacheForNestedQuery": true
  }
}
```

Supported `coveoField` properties are:

- `sync`
- `description`
- `type`
- `facet`
- `includeInQuery`
- `includeInResults`
- `mergeWithLexicon`
- `multiValueFacet`
- `ranking`
- `sort`
- `smartDateFacet`
- `stemming`
- `useCacheForComputedFacet`
- `useCacheForNestedQuery`
- `useCacheForNumericQuery`
- `useCacheForSort`

Recommended flow:

1. Upload the JSON file to IMPEX.
2. Run `coveoFieldMappingImport` if the SFCC profile and rows are not imported yet.
3. Run `coveoPlatformFieldCreate` with the same `sourceFile`.
4. In Coveo, verify the new fields before running the first full export.

For alternate-language fields:

1. Configure `alternateLocales` on the export target.
2. Leave `sourceFile` blank and run `coveoPlatformFieldCreate` with that target's `targetId`.
3. Verify the generated fields in Coveo.
4. Run a full export for the changed target before resuming deltas.

## 7E. Audit populated catalog attributes before creating mappings

Business Manager path: `Administration > Operations > Jobs`

Use this job when you want to know which product and primary-category attributes are actually populated in a catalog before building `CoveoCatalogFieldMapping` rows.

The cartridge includes a task-oriented job named `coveoCatalogAttributeAudit`. It scans one catalog in one locale and writes:

- a detailed JSON report
- a flat CSV summary

Both files are written under IMPEX, by default in `/src/coveo/reports/catalog-attributes/`.

Recommended flow for the new Mondou catalog:

1. Open `Administration > Operations > Jobs`.
2. Open `coveoCatalogAttributeAudit`.
3. Run it once with:
   - `catalogId=mondou_CA-storefront`
   - `locale=en_CA`
   - `outputPath=/src/coveo/reports/catalog-attributes/`
   - `sampleLimit=5`
   - `maxProducts=0`
4. Run it again with:
   - `catalogId=mondou_CA-storefront`
   - `locale=fr_CA`
5. Download or inspect the generated JSON and CSV files from IMPEX.

What the report includes:

- system and custom product attributes that have at least one populated value
- system and custom primary-category attributes that have at least one populated value
- value type, localizable flag, and assigned attribute groups
- counts of how many scanned products contain a value
- product-type breakdowns such as master vs variant vs standard
- sample raw values and sample display values
- a suggested `valueMode` such as `raw`, `displayValue`, or `displayValueArray`

This is especially useful before creating mapping JSON files because it helps answer:

- whether a value is really populated in the imported catalog
- whether a value mostly lives on masters or variants
- whether an enum should probably use `displayValue`
- whether a category attribute like `sizeChartID` is worth mapping from `primaryCategory`

## 8. Configure the Commerce catalog mappings

After the first successful import, verify the catalog configuration or source mappings in Coveo:

- Product identifier maps to `ec_product_id`
- Variant identifier maps to `ec_variant_id`
- Grouping maps to `ec_item_group_id`
- Item type maps to `objecttype`
- `permanentid` maps to the `permanentid` metadata key emitted by the export
- `language` maps to the `language` metadata key emitted by the export
- Base price maps to `ec_price`
- Promotional price maps to `ec_promo_price` if you want Coveo to recognize promotional pricing

Remove any mapping that still uses the legacy `ec_productid` field.

If automatic catalog mappings do not resolve the standard field names correctly, add explicit mappings for:

- `ec_product_id`
- `ec_variant_id`
- `ec_item_group_id`
- `objecttype`
- `permanentid`
- `language`
- `ec_price`
- `ec_promo_price`

## 9. Run the first product export

Business Manager path: `Administration > Operations > Jobs`

The metadata imports two jobs:

- `coveoProductExportFull`
- `coveoProductExportDelta`

Both jobs now accept an optional `targetId` parameter:

- when no targets exist, the jobs use the legacy site-level source and sync state
- when one target exists, the jobs automatically use that target
- when multiple targets exist, pass `targetId` explicitly or the job fails fast

For a first test, run the full export once. The full job performs update-based uploads and finishes with `deleteolderthan` to reconcile removed items for the resolved target source. A full export with zero eligible products uses a delete-only ordering boundary and still clears older source content.

Do not run the delta job before the first successful full sync. Manifest-enabled modes require the compatible active manifest created by that full run.

For `all` and `online_and_searchable`, the delta job scans current root products and compares SHA-256 payload checksums and document IDs one manifest shard at a time. It sends only changed additions/updates and removals. This allows it to detect physical deletion, catalog unassignment, variant removal, representative-document changes, and time-based online transitions even when `lastModified` did not change.

### Delta reconciliation modes and scheduling

The `coveoProductExportDelta` step has these reconciliation parameters:

| Parameter | Imported default | Behavior |
| --- | --- | --- |
| `reconciliationMode` | `auto` | Accepts `auto`, `fast`, or `deep`. |
| `forceDeepReconciliation` | `false` | When `true`, forces this run to use deep reconciliation regardless of the selected mode. |
| `maxDeepReconciliationAgeHours` | `24` | Maximum age of the last successful deep baseline before `auto` selects deep again. |

The modes differ as follows:

- `auto` is the recommended operational mode. It selects fast when the active manifest contains compatible signatures from a successful full or deep run. It selects deep when no usable baseline exists, migrated records lack the required signatures, the configured maximum deep age has elapsed, or `forceDeepReconciliation=true`.
- `fast` scans every current root using lightweight presence, eligibility, modification, variant-membership, and document-ownership descriptors. It carries unchanged manifest records forward and generates complete Coveo payloads only for dirty roots. Explicit fast mode requires a usable deep baseline and reports a clear error rather than treating roots omitted from payload generation as deleted.
- `deep` regenerates and checksums the complete payload for every current root, matching the previous manifest-delta workload, but still uploads only changed `addOrUpdate` and `delete` operations.

A fast run remains an O(N) lightweight scan because immediate deletion detection and cross-root document ownership require seeing the complete current root set. Its expensive payload-generation and upload work is O(K), where K is the number of dirty roots. The lightweight scan is expected and should not be mistaken for a full payload export.

When upgrading an existing manifest, keep `reconciliationMode=auto`. Older records without compatible change and eligibility signatures cause one migration deep run, which seeds the new baseline without manual IMPEX state changes. A new target still requires its initial full export, and an incompatible target fingerprint still requires another full export.

Recommended production scheduling:

1. Run `reconciliationMode=auto` every 5–15 minutes, provided a representative run completes before the next trigger and does not overlap the source lock.
2. Keep a periodic deep reconciliation as an operational backstop. Daily is recommended with the imported 24-hour maximum; `auto` performs the age-triggered deep run even if no separate deep job is configured.
3. In price-book, promotion, or category import job chains, invoke the delta step afterward with `forceDeepReconciliation=true`. These dependencies can change exported payloads without changing product timestamps, so forcing deep gives immediate refresh instead of waiting for the bounded-staleness window.

With the default maximum age, changes to external price, promotion, or category state that are not connected to a dirty-root or force-deep signal can remain stale for at most 24 hours, assuming scheduled deltas and the resulting deep reconciliation complete successfully. Fast mode still immediately handles changes visible in its lightweight scan, including removed or newly ineligible products, variant membership, and product modification signals.

Each run writes a concise mode-selection message and end-of-run summary rather than per-product INFO logs. The summary includes the selected mode and reason, roots scanned/carried forward/generated/removed, dirty-root reasons, add/update and delete counts, lightweight-scan/payload-generation/reconciliation/upload durations, and the deep-baseline timestamp and age.

Troubleshooting:

- If explicit `fast` reports a missing or unusable baseline, switch to `auto` or run `deep` once; do not edit manifest files manually.
- If `auto` repeatedly selects deep, inspect the mode-selection reason and deep-baseline timestamp. Confirm that a deep run can finish, upload, checkpoint, and promote successfully, and check whether the 24-hour age or a force-deep value is responsible.
- If price, promotion, or category output appears stale, run one delta with `forceDeepReconciliation=true`, then verify that the related import chain requests force-deep and that the periodic deep schedule is succeeding.
- If runs overlap or report an active source lock, increase the interval beyond the observed summary duration; never remove a lock until you confirm no export owns it.
- A source-ownership file is durable and is different from a temporary source lock. If a retired test target previously claimed a source that you intentionally want to reassign, first confirm that no export is active, remove or reconfigure the retired target, and verify that the new target is the only target using that `coveoSourceId`. Then remove only the `coveo_catalog_source_<sourceKey>.json` ownership file named in the error and run a new full export. Do not remove ownership state merely to let two active targets share one source.
- If the job reports an incompatible target fingerprint, run a full export. Deep reconciliation does not replace the full export required after target scope, locale, source, structure, eligibility, or mapping-profile changes.
- If the lightweight scan count remains catalog-sized while few roots are generated, that is healthy fast-mode behavior: the O(N) ownership scan protects deletion correctness while expensive work remains selective.

Catalog export state is stored under `IMPEX/src/coveo/state/catalog-export/`:

- immutable generation shards contain root IDs, document IDs, and payload checksums
- a small pointer identifies the active successful generation
- a source-ownership file prevents multiple targets from reconciling the same source
- an owner-token-protected source lock prevents overlapping full and delta runs
- candidate payload data is removed from shards before promotion
- failed runs remove their candidate generation and leave the active generation unchanged

Do not manually remove a current lock until you have confirmed that no full or delta job is active. SFCC jobs can legitimately run for many hours, so locks are never stolen automatically based only on age. If an instance restart or cancelled execution leaves a stale lock, confirm that the target source has no active export and then remove only that `.lock` file. Preserve the rest of the manifest directory when copying or restoring IMPEX operational state.

Operator tip:

- if your site has more than one export target, write down the exact `targetId` before opening the job
- keep the IMPEX export JSON from the first successful run as a baseline sample for later troubleshooting

## Important note about the imported job site context

The metadata archive no longer imports placeholder site preference values, so configure all ingestion preferences on your actual target site.

The job metadata still ships with `RefArch` as the example site context. If your sandbox does not have `RefArch`, update the imported jobs in Business Manager to use your real site ID before running them.

## Recommended first-run sequence

1. Copy `dw.example.json` to `dw.json` and fill in the real values.
2. Run `npm run uploadCartridge`.
3. Import `metadata/metadata.zip`.
4. Update the Business Manager site cartridge paths for both the Business Manager site and the export site.
5. Activate the uploaded code version.
6. Configure the `int.coveo.api.cred` service credential URL and password.
7. Set the real Coveo org on the target site.
8. If you need multi-locale or market-specific exports, create the `CoveoCatalogExportTarget` objects, assign a distinct Coveo source to each, select the required `productEligibilityMode`, and note their `targetId` values.
9. If you need extra mapped fields, create `CoveoCatalogFieldMappingProfile` and `CoveoCatalogFieldMapping` objects, then assign `mappingProfileId` on the target.
10. Verify the Commerce catalog mappings use `ec_product_id`, and also `ec_variant_id` when the target uses `product_variant`.
11. Run `coveoProductExportFull`, adding `targetId` when you are exporting a specific target.
12. Inspect the exported JSON under IMPEX and confirm the payload uses `addOrUpdate`, `ec_product_id`, the expected `language`, any configured extra fields, and `ec_variant_id` only for `product_variant` targets.
13. Inspect the indexed content in the Coveo Content Browser and catalog inspection views.
14. Confirm the manifest files were created under `IMPEX/src/coveo/state/catalog-export/` for `all` or `online_and_searchable`.
15. Only after the full sync validates, run `coveoProductExportDelta` for the same resolved target with the imported `reconciliationMode=auto`, `forceDeepReconciliation=false`, and `maxDeepReconciliationAgeHours=24` defaults.

## Validation checklist

After the full catalog update, inspect at least:

- one standalone product
- one master product with multiple colors
- one variant under that grouped product

Confirm that:

- `Product` items contain `ec_product_id`
- `Product` items set `permanentid = ec_product_id`
- every `Product` item contains `ec_item_group_id`
- standalone products set `ec_item_group_id = ec_product_id`
- every item contains `language`
- `language` matches the configured export target
- `ec_price` contains the base or list price
- `ec_promo_price` is present only when the current sell price is lower than the base price
- `ec_images` is an array of `large` gallery images
- `ec_thumbnails` is an array of `medium` images
- products without catalog media fall back to the configured placeholder URL when one is set
- standalone products export only a `Product` item
- grouped products share `ec_item_group_id = <masterID>`
- `product_variant` targets also emit `Variant` items with both `ec_product_id` and `ec_variant_id`, and each `Variant` sets `permanentid = ec_variant_id`
- `product_only` targets emit no `Variant` items; each consolidated variant-backed `Product` sets `ec_product_id = permanentid = ec_sku = <variant SKU>`
- `product_only` targets export one `Product` row per variant SKU when a master contains many variants
- when a target uses `catalogId`, only that catalog subset reaches the configured source
- when a target uses `mappingProfileId`, only that target receives the configured extra mapped fields
- `online_and_searchable` omits offline or non-searchable standalone products
- `online_and_searchable` omits offline or non-searchable mastered variants and variants whose master is offline
- changing an indexed standalone product to offline or non-searchable, or its master to offline, produces delta deletes
- changing an indexed mastered variant to offline or non-searchable produces a delta `delete`
- deleting or unassigning an indexed product produces a delta `delete`
- products crossing `onlineFrom` or `onlineTo` are reconciled on the next delta even without a new `lastModified`

## Suggested screenshots to capture from a real sandbox

The visuals already in this repo are useful for process and structure decisions, but the most helpful end-user screenshots will still come from a representative Business Manager sandbox because menu labels and permissions can vary by environment.

Capture these screens first if you want to turn this guide into a step-by-step runbook:

| Suggested screenshot | Why it helps | Best section |
| --- | --- | --- |
| `site-import-export-metadata.png` | shows where to import `metadata/metadata.zip` and what a successful import looks like | section 3 |
| `services-coveo-credentials.png` | shows the `int.coveo.http.api` and `int.coveo.platform.http.api` credentials in context | sections 6 and 6a |
| `outbound-connections-coveo.png` | makes the Push API and S3 allowlist step much less abstract | section 6b |
| `site-preferences-coveo-catalog-ingestion.png` | helps operators find the `Coveo Catalog Ingestion` preference group quickly | section 7 |
| `custom-object-export-target.png` | shows the exact fields on `CoveoCatalogExportTarget` while creating a target | section 7A |
| `custom-object-field-mapping-profile.png` | helps explain the difference between a mapping profile and individual mapping rows | section 7B |
| `job-coveo-field-mapping-import.png` | shows the `sourceFile` and `replaceExistingMappings` parameters | section 7C |
| `job-coveo-catalog-attribute-audit.png` | helps users run the audit with the correct `catalogId` and `locale` | section 7E |
| `job-coveo-product-export-full.png` | shows where to pass `targetId` on the first full export | section 9 |
