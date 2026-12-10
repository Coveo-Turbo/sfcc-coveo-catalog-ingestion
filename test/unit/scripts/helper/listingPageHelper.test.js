'use strict';

var path = require('path');
var assert = require('chai').assert;
var proxyquire = require('proxyquire').noCallThru();

var currentLocale = 'en_CA';

function createHashSet() {
    function HashSet() {
        this.values = [];
    }

    HashSet.prototype.add = function (value) {
        if (!this.contains(value)) {
            this.values.push(value);
        }
    };

    HashSet.prototype.contains = function (value) {
        return this.values.indexOf(value) !== -1;
    };

    return HashSet;
}

function createHashMap() {
    function HashMap() {
        this.store = {};
    }

    HashMap.prototype.containsKey = function (key) {
        return Object.prototype.hasOwnProperty.call(this.store, key);
    };

    HashMap.prototype.get = function (key) {
        return this.store[key];
    };

    HashMap.prototype.put = function (key, value) {
        this.store[key] = value;
    };

    return HashMap;
}

function createIterator(values, onClose) {
    var index = 0;

    return {
        hasNext: function () {
            return index < values.length;
        },
        next: function () {
            var value = values[index];
            index += 1;
            return value;
        },
        close: function () {
            if (onClose) {
                onClose();
            }
        }
    };
}

function createCollection(values) {
    return {
        toArray: function () {
            return values;
        }
    };
}

function createCategory(id, displayName, children, online) {
    var localizedDisplayName = displayName;

    if (displayName && typeof displayName === 'object') {
        localizedDisplayName = displayName;
    }

    return {
        ID: id,
        get displayName() {
            if (localizedDisplayName && typeof localizedDisplayName === 'object') {
                return localizedDisplayName[currentLocale] || localizedDisplayName['x-default'] || localizedDisplayName.default || '';
            }

            return localizedDisplayName;
        },
        name: id,
        online: online !== false,
        onlineSubCategories: createCollection(children || [])
    };
}

// Overridden per test to emulate the SFCC URL rules of a given instance.
var platformUrlResolver = null;

function createUrlUtils() {
    return {
        url: function (action, parameterName, parameterValue) {
            assert.strictEqual(action, 'Search-Show');
            assert.strictEqual(parameterName, 'cgid');

            if (!platformUrlResolver) {
                return '/' + parameterValue;
            }

            return platformUrlResolver(parameterValue, currentLocale);
        }
    };
}

function createHelper(catalog, products) {
    return proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/helper/listingPageHelper'), {
        'dw/catalog/CatalogMgr': {
            getCatalog: function (catalogId) {
                assert.strictEqual(catalogId, 'mondou-ca');
                return catalog;
            },
            getSiteCatalog: function () {
                return catalog;
            }
        },
        'dw/catalog/ProductMgr': {
            queryProductsInCatalog: function (requestedCatalog) {
                assert.strictEqual(requestedCatalog, catalog);
                return createIterator(products || []);
            }
        },
        'dw/system/Logger': {
            getLogger: function () {
                return {
                    warn: function () {},
                    error: function () {}
                };
            }
        },
        'dw/util/HashMap': createHashMap(),
        'dw/util/HashSet': createHashSet(),
        'dw/web/URLUtils': createUrlUtils(),
        '*/cartridge/scripts/helper/exportTargetHelper': {
            applyRequestLocale: function (exportContext) {
                var previousLocale = currentLocale;
                currentLocale = exportContext.locale;
                return previousLocale;
            },
            restoreRequestLocale: function (previousLocale) {
                currentLocale = previousLocale || 'en_CA';
            }
        },
        '*/cartridge/scripts/helper/listingPageService': {
            LISTING_PAGE_BULK_LIMIT: 100
        }
    });
}

function createExportContext(overrides) {
    var context = {
        catalogId: 'mondou-ca',
        locale: 'en_CA',
        language: 'en',
        coveoCountry: 'CA',
        coveoCurrency: 'CAD',
        coveoTrackingId: 'mondou_ca',
        storefrontBaseUrl: 'https://www.mondou.com',
        listingCategoryUrlTemplate: '/{categorySlugPath}',
        listingBrandUrlTemplate: '/brands/{brandSlug}',
        listingSlugAmpersandToken: 'and'
    };

    Object.keys(overrides || {}).forEach(function (key) {
        context[key] = overrides[key];
    });

    return context;
}

describe('listingPageHelper', function () {
    beforeEach(function () {
        platformUrlResolver = null;
        currentLocale = 'en_CA';
    });

    it('generates category listing pages with pipe-delimited ec_category filters and localized slugs', function () {
        var food = createCategory('cat-food', 'Food & Treats', []);
        var cat = createCategory('cat', 'Cat', [food]);
        var catalog = {
            root: createCategory('root', 'Root', [cat])
        };
        var helper = createHelper(catalog, []);

        var listingPages = helper.buildDesiredListingPages(createExportContext());

        assert.lengthOf(listingPages, 2);
        assert.strictEqual(listingPages[0].name, 'Cat');
        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/cat',
            '/cat'
        ]);
        assert.deepEqual(listingPages[0].pageRules[0].filters[0], {
            fieldName: 'ec_category',
            operator: 'contains',
            value: {
                type: 'array',
                values: ['Cat']
            }
        });
        assert.deepEqual(listingPages[0].pageRules[0].locales, [{
            language: 'en',
            country: 'CA',
            currency: 'CAD'
        }]);

        assert.strictEqual(listingPages[1].name, 'Cat > Food & Treats');
        assert.sameMembers(listingPages[1].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/cat/food-and-treats',
            '/cat/food-and-treats'
        ]);
        assert.deepEqual(listingPages[1].pageRules[0].filters[0].value.values, ['Cat|Food & Treats']);
    });

    it('emits one exact /c/<categoryId> key when listingUrlSource is category_id', function () {
        var dry = createCategory('dog-food-dry', 'Dry', []);
        var food = createCategory('dog-food', 'Food', [dry]);
        var catalog = { root: createCategory('root', 'Root', [food]) };
        var helper = createHelper(catalog, []);
        var resolverCalls = 0;
        var listingPages;

        platformUrlResolver = function () {
            resolverCalls += 1;
            return '/should-not-be-used/';
        };

        listingPages = helper.buildDesiredListingPages(createExportContext({
            listingUrlSource: 'category_id'
        }));

        assert.strictEqual(resolverCalls, 0, 'category_id mode must not call URLUtils');
        assert.lengthOf(listingPages, 2);

        // Exactly one pattern: no absolute variant, no trailing slash, no locale.
        assert.deepEqual(listingPages[1].patterns, [{ url: '/c/dog-food-dry' }]);
        assert.deepEqual(listingPages[0].patterns, [{ url: '/c/dog-food' }]);
        // The page rule still keys on the catalog path.
        assert.deepEqual(listingPages[1].pageRules[0].filters[0].value.values, ['Food|Dry']);
    });

    it('serves every locale from one category_id key', function () {
        var food = createCategory('dog-food', { en_CA: 'Food', fr_CA: 'Nourriture' }, []);
        var helper = createHelper({ root: createCategory('root', 'Root', [food]) }, []);

        var listingPages = helper.buildDesiredListingPages([
            createExportContext({ locale: 'en_CA', language: 'en', listingUrlSource: 'category_id' }),
            createExportContext({ locale: 'fr_CA', language: 'fr', listingUrlSource: 'category_id' })
        ]);

        // One page and one key for both locales. Each locale still gets its own
        // page rule, because ec_category holds the localized display name.
        assert.lengthOf(listingPages, 1, 'both locales share one page');
        assert.deepEqual(listingPages[0].patterns, [{ url: '/c/dog-food' }]);
        assert.lengthOf(listingPages[0].pageRules, 2);
        assert.deepEqual(listingPages[0].pageRules[0].locales, [
            { language: 'en', country: 'CA', currency: 'CAD' }
        ]);
        assert.deepEqual(listingPages[0].pageRules[0].filters[0].value.values, ['Food']);
        assert.deepEqual(listingPages[0].pageRules[1].locales, [
            { language: 'fr', country: 'CA', currency: 'CAD' }
        ]);
        assert.deepEqual(listingPages[0].pageRules[1].filters[0].value.values, ['Nourriture']);
    });

    it('ignores storefrontBaseUrl and the legacy brand alias in category_id mode', function () {
        var brand = createCategory('brands-soos', 'Soos', []);
        var brands = createCategory('brands', 'Brands', [brand]);
        var helper = createHelper({ root: createCategory('root', 'Root', [brands]) }, []);

        var listingPages = helper.buildDesiredListingPages(createExportContext({
            storefrontBaseUrl: 'https://www.mondou.com/s/CA',
            listingBrandUrlTemplate: '/brands/{brandSlug}',
            listingUrlSource: 'category_id'
        }));

        listingPages.forEach(function (listingPage) {
            assert.lengthOf(listingPage.patterns, 1, listingPage.name + ' must have exactly one pattern');
            assert.match(listingPage.patterns[0].url, /^\/c\//, 'no host prefix');
        });
        assert.sameMembers(listingPages.map(function (page) {
            return page.patterns[0].url;
        }), ['/c/brands', '/c/brands-soos']);
    });

    it('honours a listingCategoryUrlTemplate only when it carries the categoryId placeholder', function () {
        var helper = createHelper({ root: createCategory('root', 'Root', []) }, []);

        assert.strictEqual(
            helper.buildCategoryKeyPath('dog-food-dry', { listingCategoryUrlTemplate: '/listing/{categoryId}' }),
            '/listing/dog-food-dry'
        );
        // A slug-mode template must not silently render as the key.
        assert.strictEqual(
            helper.buildCategoryKeyPath('dog-food-dry', { listingCategoryUrlTemplate: '/{categorySlugPath}' }),
            '/c/dog-food-dry'
        );
        assert.strictEqual(helper.buildCategoryKeyPath('dog-food-dry', {}), '/c/dog-food-dry');
        assert.strictEqual(helper.buildCategoryKeyPath('', {}), '');
    });

    it('derives listing page URLs from SFCC URL rules when listingUrlSource is platform', function () {
        var chewy = createCategory('dog-treats-soft-chewy', 'Soft & Chewy', []);
        var treats = createCategory('dog-treats', 'Treats', [chewy]);
        var dog = createCategory('dog', 'Dog', [treats]);
        var catalog = {
            root: createCategory('root', 'Root', [dog])
        };
        var helper = createHelper(catalog, []);
        var platformPathsById = {
            dog: '/shop-by-pet/dog/',
            'dog-treats': '/shop-by-pet/dog/treats/',
            // SFCC keeps the ampersand percent-encoded; slugify() would emit soft-and-chewy.
            'dog-treats-soft-chewy': '/shop-by-pet/dog/treats/soft-%26-chewy/'
        };
        var listingPages;

        platformUrlResolver = function (categoryId) {
            return platformPathsById[categoryId];
        };

        listingPages = helper.buildDesiredListingPages(createExportContext({
            listingUrlSource: 'platform'
        }));

        assert.lengthOf(listingPages, 3);
        assert.sameMembers(listingPages[2].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/shop-by-pet/dog/treats/soft-%26-chewy/',
            '/shop-by-pet/dog/treats/soft-%26-chewy/'
        ]);
        // The page rule still keys on the catalog path, not on the URL.
        assert.deepEqual(listingPages[2].pageRules[0].filters[0].value.values, ['Dog|Treats|Soft & Chewy']);
    });

    it('keeps template URLs when listingUrlSource is absent or template', function () {
        var chewy = createCategory('dog-treats-soft-chewy', 'Soft & Chewy', []);
        var catalog = {
            root: createCategory('root', 'Root', [chewy])
        };
        var helper = createHelper(catalog, []);
        var resolverCalls = 0;
        var listingPages;

        platformUrlResolver = function () {
            resolverCalls += 1;
            return '/shop-by-pet/dog/treats/soft-%26-chewy/';
        };

        listingPages = helper.buildDesiredListingPages(createExportContext());

        assert.strictEqual(resolverCalls, 0, 'template mode must not call URLUtils');
        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/soft-and-chewy',
            '/soft-and-chewy'
        ]);

        listingPages = helper.buildDesiredListingPages(createExportContext({
            listingUrlSource: 'template'
        }));

        assert.strictEqual(resolverCalls, 0, 'explicit template mode must not call URLUtils');
        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/soft-and-chewy',
            '/soft-and-chewy'
        ]);
    });

    it('resolves a platform listing URL per export-target locale', function () {
        var food = createCategory('dog-food', {
            en_CA: 'Food',
            fr_CA: 'Nourriture'
        }, []);
        var catalog = {
            root: createCategory('root', 'Root', [food])
        };
        var helper = createHelper(catalog, []);
        var listingPages;

        platformUrlResolver = function (categoryId, locale) {
            return locale === 'fr_CA'
                ? '/fr-CA/animalerie/chien/nourriture/'
                : '/en-CA/shop-by-pet/dog/food/';
        };

        listingPages = helper.buildDesiredListingPages([
            createExportContext({
                locale: 'en_CA',
                language: 'en',
                listingUrlSource: 'platform'
            }),
            createExportContext({
                locale: 'fr_CA',
                language: 'fr',
                listingUrlSource: 'platform'
            })
        ]);

        assert.lengthOf(listingPages, 1);
        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/en-CA/shop-by-pet/dog/food/',
            '/en-CA/shop-by-pet/dog/food/',
            'https://www.mondou.com/fr-CA/animalerie/chien/nourriture/',
            '/fr-CA/animalerie/chien/nourriture/'
        ]);
    });

    it('does not duplicate the site path when storefrontBaseUrl already carries it', function () {
        // Regression: URLUtils returns the full site-relative path including /s/CA,
        // and storefrontBaseUrl also ended in /s/CA, producing /s/CA/s/CA/...
        var dry = createCategory('dog-food-dry', 'Dry', []);
        var helper = createHelper({
            root: createCategory('root', 'Root', [dry])
        }, []);
        var listingPages;

        platformUrlResolver = function () {
            return '/s/CA/shop-by-pet/dog/food/dry/';
        };

        listingPages = helper.buildDesiredListingPages(createExportContext({
            storefrontBaseUrl: 'https://blfp-004.my.commercecloud.salesforce.com/s/CA',
            listingUrlSource: 'platform'
        }));

        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://blfp-004.my.commercecloud.salesforce.com/s/CA/shop-by-pet/dog/food/dry/',
            '/s/CA/shop-by-pet/dog/food/dry/'
        ]);
    });

    it('still honours a storefrontBaseUrl path prefix in template mode', function () {
        var dry = createCategory('dog-food-dry', 'Dry', []);
        var helper = createHelper({
            root: createCategory('root', 'Root', [dry])
        }, []);

        var listingPages = helper.buildDesiredListingPages(createExportContext({
            storefrontBaseUrl: 'https://blfp-004.my.commercecloud.salesforce.com/s/CA'
        }));

        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://blfp-004.my.commercecloud.salesforce.com/s/CA/dry',
            '/dry'
        ]);
    });

    it('extracts the origin from a storefront base URL', function () {
        var helper = createHelper({ root: createCategory('root', 'Root', []) }, []);

        assert.strictEqual(helper.buildOriginUrl('https://host.example.com/s/CA'), 'https://host.example.com');
        assert.strictEqual(helper.buildOriginUrl('https://host.example.com/s/CA/'), 'https://host.example.com');
        assert.strictEqual(helper.buildOriginUrl('https://host.example.com'), 'https://host.example.com');
        assert.strictEqual(helper.buildOriginUrl('https://host.example.com:8443/s/CA'), 'https://host.example.com:8443');
        assert.strictEqual(helper.buildOriginUrl('host.example.com/s/CA'), 'host.example.com');
        assert.strictEqual(helper.buildOriginUrl(''), '');
    });

    it('keeps only the path when SFCC returns an absolute category URL', function () {
        var food = createCategory('dog-food', 'Food', []);
        var helper = createHelper({
            root: createCategory('root', 'Root', [food])
        }, []);
        var listingPages;

        platformUrlResolver = function () {
            return 'https://staging.instance.demandware.net/shop-by-pet/dog/food/';
        };

        listingPages = helper.buildDesiredListingPages(createExportContext({
            listingUrlSource: 'platform'
        }));

        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/shop-by-pet/dog/food/',
            '/shop-by-pet/dog/food/'
        ]);
    });

    it('falls back to the template URL when SFCC cannot resolve a category URL', function () {
        var food = createCategory('dog-food', 'Food & Treats', []);
        var helper = createHelper({
            root: createCategory('root', 'Root', [food])
        }, []);
        var listingPages;

        platformUrlResolver = function () {
            throw new Error('URLUtils is unavailable in this job context.');
        };

        listingPages = helper.buildDesiredListingPages(createExportContext({
            listingUrlSource: 'platform'
        }));

        assert.sameMembers(listingPages[0].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/food-and-treats',
            '/food-and-treats'
        ]);
    });

    it('excludes configured root categories from generated category listing pages', function () {
        var productsRoot = createCategory('products', 'Products', [
            createCategory('products-dog', 'Dog', [])
        ]);
        var brandsRoot = createCategory('brands', 'Brands', [
            createCategory('brands-first-choice', '1st Choice', [])
        ]);
        var helper = createHelper({
            root: createCategory('root', 'Root', [productsRoot, brandsRoot])
        }, []);

        var listingPages = helper.buildDesiredListingPages(createExportContext(), {
            excludedCategoryRoots: ['PRODUCTS']
        });

        assert.lengthOf(listingPages, 2);
        assert.sameMembers(listingPages.map(function (listingPage) {
            return listingPage.name;
        }), ['Brands', 'Brands > 1st Choice']);
    });

    it('excludes configured root categories using root category names', function () {
        var productsRoot = createCategory('catalog-root-products', 'Products', [
            createCategory('products-dog', 'Dog', [])
        ]);
        var brandsRoot = createCategory('catalog-root-brands', 'Brands', [
            createCategory('brands-first-choice', '1st Choice', [])
        ]);
        var helper = createHelper({
            root: createCategory('root', 'Root', [productsRoot, brandsRoot])
        }, []);

        var listingPages = helper.buildDesiredListingPages(createExportContext(), {
            excludedCategoryRoots: ['products']
        });

        assert.lengthOf(listingPages, 2);
        assert.sameMembers(listingPages.map(function (listingPage) {
            return listingPage.name;
        }), ['Brands', 'Brands > 1st Choice']);
    });

    it('merges locale-specific category pages and preserves legacy brand URLs as aliases', function () {
        var food = createCategory('cat-food', {
            'en_CA': 'Food & Treats',
            'fr_CA': 'Nourriture et friandises'
        }, []);
        var brands = createCategory('brands', {
            'en_CA': 'Brands',
            'fr_CA': 'Marques'
        }, [
            createCategory('brands-vetdiet', 'vetdiet', [])
        ]);
        var cat = createCategory('cat', {
            'en_CA': 'Cat',
            'fr_CA': 'Chat'
        }, [food]);
        var catalog = {
            root: createCategory('root', 'Root', [cat, brands])
        };
        var helper = createHelper(catalog, []);
        var listingPages = helper.buildDesiredListingPages([
            createExportContext({
                locale: 'en_CA',
                language: 'en',
                coveoTrackingId: 'mondou',
                coveoCountry: 'CA',
                coveoCurrency: 'CAD',
                listingCategoryUrlTemplate: '/en-CA/categories/{categorySlugPath}',
                listingBrandUrlTemplate: '/en-CA/brands/{brandSlug}'
            }),
            createExportContext({
                locale: 'fr_CA',
                language: 'fr',
                coveoTrackingId: 'mondou',
                coveoCountry: 'CA',
                coveoCurrency: 'CAD',
                listingCategoryUrlTemplate: '/fr-CA/categories/{categorySlugPath}',
                listingBrandUrlTemplate: '/fr-CA/marques/{brandSlug}',
                listingSlugAmpersandToken: 'et'
            })
        ]);

        assert.lengthOf(listingPages, 4);

        var catPage = listingPages.filter(function (listingPage) {
            return listingPage.name === 'Cat';
        })[0];
        var foodPage = listingPages.filter(function (listingPage) {
            return listingPage.name === 'Cat > Food & Treats';
        })[0];
        var brandsPage = listingPages.filter(function (listingPage) {
            return listingPage.name === 'Brands';
        })[0];
        var legacyBrandAliasPage = listingPages.filter(function (listingPage) {
            return listingPage.name === 'Brands > vetdiet';
        })[0];

        assert.isOk(catPage);
        assert.isOk(foodPage);
        assert.isOk(brandsPage);
        assert.isOk(legacyBrandAliasPage);

        assert.sameMembers(catPage.patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/en-CA/categories/cat',
            '/en-CA/categories/cat',
            'https://www.mondou.com/fr-CA/categories/chat',
            '/fr-CA/categories/chat'
        ]);
        assert.lengthOf(catPage.pageRules, 2);
        assert.sameMembers(catPage.pageRules[0].locales.concat(catPage.pageRules[1].locales).map(function (locale) {
            return locale.language + '_' + locale.country;
        }), ['en_CA', 'fr_CA']);
        assert.sameMembers(catPage.pageRules.map(function (rule) {
            return rule.filters[0].value.values[0];
        }), ['Cat', 'Chat']);

        assert.sameMembers(foodPage.patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/en-CA/categories/cat/food-and-treats',
            '/en-CA/categories/cat/food-and-treats',
            'https://www.mondou.com/fr-CA/categories/chat/nourriture-et-friandises',
            '/fr-CA/categories/chat/nourriture-et-friandises'
        ]);
        assert.lengthOf(foodPage.pageRules, 2);
        assert.sameMembers(foodPage.pageRules.map(function (rule) {
            return rule.filters[0].value.values[0];
        }), [
            'Cat|Food & Treats',
            'Chat|Nourriture et friandises'
        ]);

        assert.sameMembers(brandsPage.pageRules.map(function (rule) {
            return rule.filters[0].value.values[0];
        }), ['Brands', 'Marques']);

        assert.sameMembers(legacyBrandAliasPage.patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/en-CA/categories/brands/vetdiet',
            '/en-CA/categories/brands/vetdiet',
            'https://www.mondou.com/en-CA/brands/vetdiet',
            '/en-CA/brands/vetdiet',
            'https://www.mondou.com/fr-CA/categories/marques/vetdiet',
            '/fr-CA/categories/marques/vetdiet',
            'https://www.mondou.com/fr-CA/marques/vetdiet',
            '/fr-CA/marques/vetdiet'
        ]);
        assert.lengthOf(legacyBrandAliasPage.pageRules, 2);
        assert.sameMembers(legacyBrandAliasPage.pageRules.map(function (rule) {
            return rule.filters[0].value.values[0];
        }), ['Brands|vetdiet', 'Marques|vetdiet']);
        assert.strictEqual(legacyBrandAliasPage.pageRules[0].filters[0].fieldName, 'ec_category');
    });

    it('generates former brand landing pages from category taxonomy', function () {
        var catalog = {
            root: createCategory('root', 'Root', [
                createCategory('brands', 'Brands', [
                    createCategory('brands-vetdiet', 'vetdiet', []),
                    createCategory('brands-rens-pets', "Ren's Pets", [])
                ])
            ])
        };
        var helper = createHelper(catalog, []);

        var listingPages = helper.buildDesiredListingPages(createExportContext({
            listingCategoryUrlTemplate: '/categories/{categorySlugPath}',
            listingBrandUrlTemplate: '/brands/{brandSlug}'
        }));

        assert.lengthOf(listingPages, 3);
        assert.sameMembers(listingPages.map(function (listingPage) {
            return listingPage.name;
        }), ['Brands', 'Brands > vetdiet', "Brands > Ren's Pets"]);

        var rensPetsPage = listingPages.filter(function (listingPage) {
            return listingPage.name === "Brands > Ren's Pets";
        })[0];
        assert.sameMembers(rensPetsPage.patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/categories/brands/rens-pets',
            '/categories/brands/rens-pets',
            'https://www.mondou.com/brands/rens-pets',
            '/brands/rens-pets'
        ]);
        assert.deepEqual(rensPetsPage.pageRules[0].filters[0], {
            fieldName: 'ec_category',
            operator: 'contains',
            value: {
                type: 'array',
                values: ["Brands|Ren's Pets"]
            }
        });
    });

    it('keeps ec_category rules when legacy brand and category URLs overlap', function () {
        var brandsCategory = createCategory('brands', 'Brands', [
            createCategory('1st-choice', '1st Choice', [])
        ]);
        var helper = createHelper({
            root: createCategory('root', 'Root', [brandsCategory])
        }, []);
        var desiredPages = helper.buildDesiredListingPages(createExportContext({
            listingCategoryUrlTemplate: '/{categorySlugPath}',
            listingBrandUrlTemplate: '/brands/{brandSlug}'
        }));
        var syncPlan = helper.planListingPageChanges(desiredPages, []);
        var listingPage = syncPlan.creates.filter(function (page) {
            return page.patterns[0].url === 'https://www.mondou.com/brands/1st-choice';
        })[0];

        assert.isDefined(listingPage);
        assert.strictEqual(listingPage.name, 'Brands > 1st Choice');
        assert.strictEqual(listingPage.pageRules[0].name, 'Include ec_category contains Brands|1st Choice');
        assert.deepEqual(listingPage.pageRules[0].filters[0], {
            fieldName: 'ec_category',
            operator: 'contains',
            value: {
                type: 'array',
                values: ['Brands|1st Choice']
            }
        });
    });

    it('splits desired listing pages into creates and updates by URL first, then name', function () {
        var helper = createHelper({
            root: createCategory('root', 'Root', [])
        }, []);
        var categoryPage = helper.buildCategoryListingPage(['Cat'], createExportContext());
        var brandCategoryPage = helper.buildCategoryListingPage({
            keyParts: ['brands', 'brands-vetdiet'],
            pathNames: ['Brands', 'vetdiet']
        }, createExportContext({
            listingCategoryUrlTemplate: '/categories/{categorySlugPath}',
            listingBrandUrlTemplate: '/brands/{brandSlug}'
        }));

        var syncPlan = helper.planListingPageChanges([categoryPage, brandCategoryPage], [
            {
                id: 'category-id',
                name: 'Old Cat Name',
                patterns: [{
                    url: 'https://www.mondou.com/cat'
                }]
            },
            {
                id: 'brand-id',
                name: 'Brands > vetdiet',
                patterns: [{
                    url: 'https://www.mondou.com/legacy-vetdiet'
                }]
            }
        ]);

        assert.lengthOf(syncPlan.creates, 0);
        assert.lengthOf(syncPlan.updates, 2);
        assert.strictEqual(syncPlan.updates[0].id, 'category-id');
        assert.strictEqual(syncPlan.updates[0].name, 'Cat');
        assert.strictEqual(syncPlan.updates[1].id, 'brand-id');
        assert.sameMembers(syncPlan.updates[1].patterns.map(function (pattern) {
            return pattern.url;
        }), [
            'https://www.mondou.com/categories/brands/vetdiet',
            '/categories/brands/vetdiet',
            'https://www.mondou.com/brands/vetdiet',
            '/brands/vetdiet'
        ]);
        assert.notProperty(syncPlan.updates[0], 'generatedType');
    });

    it('skips duplicate generated listing pages but still fails on duplicate existing pages', function () {
        var helper = createHelper({
            root: createCategory('root', 'Root', [])
        }, []);
        var categoryPage = helper.buildCategoryListingPage(['Cat'], createExportContext());
        var duplicatedCategoryPage = helper.buildCategoryListingPage(['Dog'], createExportContext({
            listingCategoryUrlTemplate: '/cat'
        }));
        var syncPlan = helper.planListingPageChanges([categoryPage, duplicatedCategoryPage], []);

        assert.lengthOf(syncPlan.creates, 1);
        assert.strictEqual(syncPlan.creates[0].name, 'Cat');

        assert.throws(function () {
            helper.planListingPageChanges([categoryPage], [
                {
                    id: 'first',
                    name: 'First',
                    patterns: [{
                        url: 'https://www.mondou.com/cat'
                    }]
                },
                {
                    id: 'second',
                    name: 'Second',
                    patterns: [{
                        url: 'https://www.mondou.com/cat'
                    }]
                }
            ]);
        }, /Duplicate CMH listing page URL/);
    });

    it('chunks listing page requests using the CMH bulk limit', function () {
        var helper = createHelper({
            root: createCategory('root', 'Root', [])
        }, []);
        var values = [];
        var index = 0;

        for (index = 0; index < 205; index += 1) {
            values.push({
                name: 'Page ' + index
            });
        }

        var chunks = helper.chunk(values, 100);

        assert.lengthOf(chunks, 3);
        assert.lengthOf(chunks[0], 100);
        assert.lengthOf(chunks[1], 100);
        assert.lengthOf(chunks[2], 5);
    });

    it('reads CMH listing page responses that use nested pagination metadata', function () {
        var calls = [];
        var exportContext = createExportContext();
        var helper;
        var pages;

        helper = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/helper/listingPageHelper'), {
            'dw/catalog/CatalogMgr': {
                getCatalog: function () {
                    return {
                        root: createCategory('root', 'Root', [])
                    };
                },
                getSiteCatalog: function () {
                    return {
                        root: createCategory('root', 'Root', [])
                    };
                }
            },
            'dw/catalog/ProductMgr': {
                queryProductsInCatalog: function () {
                    return createIterator([]);
                }
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        warn: function () {},
                        error: function () {}
                    };
                }
            },
            'dw/util/HashMap': createHashMap(),
            'dw/util/HashSet': createHashSet(),
            'dw/web/URLUtils': createUrlUtils(),
            '*/cartridge/scripts/helper/exportTargetHelper': {
                applyRequestLocale: function (context) {
                    var previousLocale = currentLocale;
                    currentLocale = context.locale;
                    return previousLocale;
                },
                restoreRequestLocale: function (previousLocale) {
                    currentLocale = previousLocale || 'en_CA';
                }
            },
            '*/cartridge/scripts/helper/listingPageService': {
                LISTING_PAGE_BULK_LIMIT: 100,
                getListingPagesPage: function (context, page) {
                    calls.push({
                        context: context,
                        page: page
                    });

                    if (page === 0) {
                        return {
                            ok: true,
                            object: {
                                pagination: {
                                    page: 0,
                                    totalPages: 2
                                },
                                items: [{
                                    id: 'page-1'
                                }]
                            }
                        };
                    }

                    return {
                        ok: true,
                        object: {
                            pagination: {
                                page: 1,
                                totalPages: 2
                            },
                            items: [{
                                id: 'page-2'
                            }]
                        }
                    };
                }
            }
        });

        pages = helper.readExistingListingPages(exportContext, function (response) {
            return response;
        });

        assert.lengthOf(pages, 2);
        assert.deepEqual(calls.map(function (call) {
            return call.page;
        }), [0, 1]);
    });

    it('reads CMH listing page responses that use results arrays', function () {
        var helper = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/helper/listingPageHelper'), {
            'dw/catalog/CatalogMgr': {
                getCatalog: function () {
                    return {
                        root: createCategory('root', 'Root', [])
                    };
                },
                getSiteCatalog: function () {
                    return {
                        root: createCategory('root', 'Root', [])
                    };
                }
            },
            'dw/catalog/ProductMgr': {
                queryProductsInCatalog: function () {
                    return createIterator([]);
                }
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        warn: function () {},
                        error: function () {}
                    };
                }
            },
            'dw/util/HashMap': createHashMap(),
            'dw/util/HashSet': createHashSet(),
            'dw/web/URLUtils': createUrlUtils(),
            '*/cartridge/scripts/helper/exportTargetHelper': {
                applyRequestLocale: function (context) {
                    var previousLocale = currentLocale;
                    currentLocale = context.locale;
                    return previousLocale;
                },
                restoreRequestLocale: function (previousLocale) {
                    currentLocale = previousLocale || 'en_CA';
                }
            },
            '*/cartridge/scripts/helper/listingPageService': {
                LISTING_PAGE_BULK_LIMIT: 100,
                getListingPagesPage: function () {
                    return {
                        ok: true,
                        object: {
                            results: [{
                                id: 'page-1'
                            }]
                        }
                    };
                }
            }
        });

        var pages = helper.readExistingListingPages(createExportContext(), function (response) {
            return response;
        });

        assert.lengthOf(pages, 1);
        assert.strictEqual(pages[0].id, 'page-1');
    });

    it('reads CMH listing page responses that return dw.util.List-like objects', function () {
        var helper = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/helper/listingPageHelper'), {
            'dw/catalog/CatalogMgr': {
                getCatalog: function () {
                    return {
                        root: createCategory('root', 'Root', [])
                    };
                },
                getSiteCatalog: function () {
                    return {
                        root: createCategory('root', 'Root', [])
                    };
                }
            },
            'dw/catalog/ProductMgr': {
                queryProductsInCatalog: function () {
                    return createIterator([]);
                }
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        warn: function () {},
                        error: function () {}
                    };
                }
            },
            'dw/util/HashMap': createHashMap(),
            'dw/util/HashSet': createHashSet(),
            'dw/web/URLUtils': createUrlUtils(),
            '*/cartridge/scripts/helper/exportTargetHelper': {
                applyRequestLocale: function (context) {
                    var previousLocale = currentLocale;
                    currentLocale = context.locale;
                    return previousLocale;
                },
                restoreRequestLocale: function (previousLocale) {
                    currentLocale = previousLocale || 'en_CA';
                }
            },
            '*/cartridge/scripts/helper/listingPageService': {
                LISTING_PAGE_BULK_LIMIT: 100,
                getListingPagesPage: function () {
                    return {
                        ok: true,
                        object: {
                            toArray: function () {
                                return [{
                                    id: 'page-1'
                                }];
                            }
                        }
                    };
                }
            }
        });

        var pages = helper.readExistingListingPages(createExportContext(), function (response) {
            return response;
        });

        assert.lengthOf(pages, 1);
        assert.strictEqual(pages[0].id, 'page-1');
    });

    it('verifies written listing pages using the refreshed listing page indexes', function () {
        var helper = createHelper({
            root: createCategory('root', 'Root', [])
        }, []);
        var categoryPage = helper.buildCategoryListingPage(['Cat'], createExportContext());
        var brandCategoryPage = helper.buildCategoryListingPage({
            keyParts: ['brands', 'brands-vetdiet'],
            pathNames: ['Brands', 'vetdiet']
        }, createExportContext({
            listingCategoryUrlTemplate: '/categories/{categorySlugPath}',
            listingBrandUrlTemplate: '/brands/{brandSlug}'
        }));

        assert.doesNotThrow(function () {
            helper.verifyWrittenListingPages([categoryPage, brandCategoryPage], [
                {
                    id: 'category-id',
                    name: 'Cat',
                    patterns: [{
                        url: 'https://www.mondou.com/cat'
                    }]
                },
                {
                    id: 'brand-id',
                    name: 'Brands > vetdiet',
                    patterns: [{
                        url: 'https://www.mondou.com/categories/brands/vetdiet'
                    }]
                }
            ]);
        });
    });
});
