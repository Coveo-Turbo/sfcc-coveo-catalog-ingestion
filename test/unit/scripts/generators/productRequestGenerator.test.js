'use strict';

var path = require('path');
var crypto = require('crypto');
var assert = require('chai').assert;
var baseProxyquire = require('proxyquire').noCallThru();

function Bytes(value) {
    this.value = value;
}

function MessageDigest() {}

MessageDigest.DIGEST_SHA_256 = 'SHA-256';
MessageDigest.prototype.digestBytes = function (bytes) {
    return bytes;
};

function proxyquire(modulePath, stubs) {
    stubs['dw/crypto/Encoding'] = {
        toHex: function (bytes) {
            return crypto.createHash('sha256').update(bytes.value, 'utf8').digest('hex');
        }
    };
    stubs['dw/crypto/MessageDigest'] = MessageDigest;
    stubs['dw/util/Bytes'] = Bytes;
    return baseProxyquire(modulePath, stubs);
}

function buildUrl(route, pid) {
    return {
        toString: function () {
            return 'https://example.com/' + route + '?pid=' + pid;
        }
    };
}

function createArrayWrapper(values) {
    return {
        toArray: function () {
            return values;
        }
    };
}

function createCategory(id, displayName, options) {
    var categoryOptions = options || {};

    return {
        ID: id,
        name: categoryOptions.name || displayName || id,
        displayName: displayName,
        online: categoryOptions.online !== false,
        parent: categoryOptions.parent || {
            ID: 'root'
        }
    };
}

function createVariationModel(colorId, sizeId) {
    return {
        getProductVariationAttribute: function (name) {
            if (name === 'color' && colorId) {
                return {
                    ID: 'color'
                };
            }

            if ((name === 'size' || name === 'accessorySize') && sizeId) {
                return {
                    ID: name
                };
            }

            return null;
        },
        getAllValues: function (attribute) {
            if (attribute.ID === 'color') {
                return createArrayWrapper([{
                    ID: colorId,
                    displayValue: colorId.toUpperCase()
                }]);
            }

            return createArrayWrapper([{
                ID: sizeId,
                displayValue: sizeId.toUpperCase()
            }]);
        }
    };
}

function createSiteCurrent(customPreferences) {
    return {
        defaultLocale: 'en_CA',
        preferences: {
            custom: customPreferences || {}
        }
    };
}

function createExportTargetHelperStub() {
    return {
        CATALOG_STRUCTURE_MODE_PRODUCT_ONLY: 'product_only',
        PRODUCT_ELIGIBILITY_MODE_LEGACY: 'legacy',
        PRODUCT_ELIGIBILITY_MODE_ONLINE_AND_SEARCHABLE: 'online_and_searchable',
        normalizeCatalogStructureMode: function (value) {
            return value ? String(value).trim().toLowerCase() : 'product_only';
        },
        normalizeProductEligibilityMode: function (value) {
            return value ? String(value).trim().toLowerCase() : 'legacy';
        },
        getLanguageFromLocale: function (locale) {
            return locale.split(/[-_]/)[0].toLowerCase();
        },
        withRequestLocale: function (locale, callback) {
            var previousLocale = global.request.locale;

            global.request.setLocale(locale);

            try {
                return callback();
            } finally {
                global.request.setLocale(previousLocale);
            }
        }
    };
}

function createProductEligibilityHelperStub() {
    function isProductEligible(product, exportContext) {
        if (!product) {
            return false;
        }

        if (!exportContext || exportContext.productEligibilityMode !== 'online_and_searchable') {
            return true;
        }

        return product.online === true && product.searchable === true;
    }

    function isMasterEligible(master, exportContext) {
        if (!master) {
            return false;
        }

        if (!exportContext || exportContext.productEligibilityMode !== 'online_and_searchable') {
            return true;
        }

        return master.online === true;
    }

    function isVariantEligible(variant, master, exportContext) {
        if (!master) {
            return isProductEligible(variant, exportContext);
        }

        return isProductEligible(variant, exportContext)
            && isMasterEligible(master, exportContext);
    }

    return {
        getEligibleVariants: function (master, exportContext) {
            return master.variants.toArray().filter(function (variant) {
                return isVariantEligible(variant, master, exportContext);
            });
        },
        isMasterEligible: isMasterEligible,
        isProductEligible: isProductEligible,
        isVariantEligible: isVariantEligible
    };
}

function createProduct(options) {
    var imageSets = options.images || {};
    var categoryAssignments = [];
    var listPrice = 99;
    var primaryCategory = Object.prototype.hasOwnProperty.call(options, 'primaryCategory')
        ? options.primaryCategory
        : createCategory('mens-shoes', 'Mens Shoes');
    var salesPrice;
    var activePriceBook;

    if (Object.prototype.hasOwnProperty.call(options, 'categories')) {
        categoryAssignments = options.categories;
    } else if (primaryCategory) {
        categoryAssignments = [primaryCategory];
    }

    if (Object.prototype.hasOwnProperty.call(options, 'listPrice')) {
        listPrice = options.listPrice;
    } else if (Object.prototype.hasOwnProperty.call(options, 'price')) {
        listPrice = options.price;
    }

    salesPrice = Object.prototype.hasOwnProperty.call(options, 'salesPrice')
        ? options.salesPrice
        : listPrice;
    activePriceBook = options.activePriceBook || {
        ID: salesPrice < listPrice ? 'sale-book' : 'list-book',
        parentPriceBook: salesPrice < listPrice ? {
            ID: 'list-book',
            parentPriceBook: null
        } : null
    };

    function createImage(url) {
        return {
            httpsURL: {
                toString: function () {
                    return url;
                }
            }
        };
    }

    return {
        ID: options.ID,
        name: options.name || ('Name ' + options.ID),
        master: !!options.master,
        variant: !!options.variant,
        online: options.online !== false,
        searchable: options.searchable !== false,
        masterProduct: options.masterProduct || null,
        creationDate: Object.prototype.hasOwnProperty.call(options, 'creationDate') ? options.creationDate : null,
        lastModified: Object.prototype.hasOwnProperty.call(options, 'lastModified') ? options.lastModified : null,
        primaryCategory: primaryCategory,
        categories: createArrayWrapper(categoryAssignments),
        priceModel: {
            price: {
                value: salesPrice
            },
            minPrice: {
                value: salesPrice
            },
            maxPrice: {
                value: listPrice
            },
            priceInfo: {
                priceBook: activePriceBook
            },
            getPriceBookPrice: function (priceBookId) {
                if (priceBookId === 'list-book') {
                    return {
                        value: listPrice
                    };
                }

                if (priceBookId === 'sale-book') {
                    return {
                        value: salesPrice
                    };
                }

                return {
                    value: listPrice
                };
            }
        },
        brand: options.brand || 'Coveo',
        shortDescription: {
            source: Object.prototype.hasOwnProperty.call(options, 'shortDescription') ? options.shortDescription : 'Short Description'
        },
        longDescription: {
            source: Object.prototype.hasOwnProperty.call(options, 'longDescription') ? options.longDescription : 'Long Description'
        },
        custom: options.custom || {},
        variationModel: createVariationModel(options.custom && options.custom.color, options.custom && options.custom.size),
        getImages: function (imageType) {
            var imageUrls = imageSets[imageType];

            if (!imageUrls) {
                return createArrayWrapper([]);
            }

            return createArrayWrapper(imageUrls.map(function (url) {
                return createImage(url);
            }));
        },
        getImage: function (imageType) {
            var imageUrls = imageSets[imageType];
            var imageUrl = imageUrls && imageUrls.length
                ? imageUrls[0]
                : null;

            return imageUrl ? createImage(imageUrl) : null;
        },
        getAttributeModel: function () {
            return {
                getAttributeDefinition: function () {
                    return null;
                }
            };
        },
        getCategories: function () {
            return createArrayWrapper(categoryAssignments);
        },
        getOnlineCategories: function () {
            return createArrayWrapper(categoryAssignments.filter(function (category) {
                return category.online !== false;
            }));
        }
    };
}

function createGeneratorForProduct(product, options) {
    options = options || {};

    return proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
        'dw/util/ArrayList': function ArrayList(values) {
            return createArrayWrapper(values);
        },
        'dw/catalog/CatalogMgr': {
            getCategory: function () {
                return null;
            }
        },
        'dw/catalog/ProductMgr': {
            getProduct: function (rootId) {
                if (options.onProductLookup) {
                    options.onProductLookup(rootId);
                }
                return product;
            }
        },
        '*/cartridge/scripts/utils/coveoConstant': {
            COVEO_CONSTANTS: {
                EXTENSION: '.html',
                MODEL: 'Authentic',
                OBJECT_TYPE_PRODUCT: 'Product',
                OBJECT_TYPE_VARIANT: 'Variant'
            }
        },
        '*/cartridge/scripts/helper/exportTargetHelper': options.exportTargetHelper || createExportTargetHelperStub(),
        '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
        '*/cartridge/scripts/helper/fieldMappingHelper': {
            applyFieldMappings: function (payload, sourceProduct) {
                payload.ec_name = sourceProduct.name;

                if (options.applyFieldMappings) {
                    options.applyFieldMappings(payload, sourceProduct);
                }

                return payload;
            }
        },
        '*/cartridge/scripts/helper/purchaseMetricHelper': {
            applyPurchaseMetrics: function () {},
            createHashMap: function () {
                return new Map();
            },
            containsMapKey: function (map, key) {
                return map.has(key);
            },
            getMapValue: function (map, key) {
                return map.get(key);
            },
            putMapValue: function (map, key, value) {
                map.set(key, value);
            }
        },
        'dw/system/Logger': {
            getLogger: function () {
                return {
                    error: function () {}
                };
            }
        },
        'dw/system/Site': {
            current: createSiteCurrent()
        },
        'dw/object/ObjectAttributeDefinition': {},
        'dw/web/URLUtils': {
            abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                return buildUrl(route, pid);
            },
            url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                return buildUrl(route, pid);
            }
        }
    });
}

describe('productRequestGenerator', function () {
    beforeEach(function () {
        global.empty = function (value) {
            return value === null
                || value === undefined
                || value === ''
                || (Array.isArray(value) && value.length === 0);
        };
    });

    afterEach(function () {
        delete global.empty;
        delete global.request;
    });

    it('exports a standalone product without creating a synthetic variant item', function () {
        var standaloneProduct = createProduct({
            ID: 'SKU-1',
            images: {
                large: [
                    'https://example.com/images/SKU-1/large-1.jpg',
                    'https://example.com/images/SKU-1/large-2.jpg'
                ]
            }
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/util/ArrayList': function ArrayList(values) {
                return {
                    toArray: function () {
                        return values;
                    }
                };
            },
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return standaloneProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-1');
        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].objecttype, 'Product');
        assert.strictEqual(exports[0].ec_product_id, 'SKU-1');
        assert.strictEqual(exports[0].permanentid, 'SKU-1');
        assert.strictEqual(exports[0].language, 'en');
        assert.strictEqual(exports[0].ec_name, 'Name SKU-1');
        assert.strictEqual(exports[0].ec_price, 99);
        assert.strictEqual(exports[0].ec_item_group_id, 'SKU-1');
        assert.strictEqual(exports[0].ec_description, '<html><body>Long Description</body></html>');
        assert.strictEqual(exports[0].ec_shortdesc, 'Short Description');
        assert.notProperty(exports[0], 'ec_promo_price');
        assert.deepEqual(exports[0].ec_images, [
            'https://example.com/images/SKU-1/large-1.jpg',
            'https://example.com/images/SKU-1/large-2.jpg'
        ]);
        assert.deepEqual(exports[0].ec_thumbnails, [
            'https://example.com/images/SKU-1/large-1.jpg',
            'https://example.com/images/SKU-1/large-2.jpg'
        ]);
        assert.notProperty(exports[0], 'ec_sfraquickview');
        assert.notProperty(exports[0], 'ec_sgquickview');
        assert.notProperty(exports[0], 'ec_variant_id');
    });

    it('uses configured placeholder URLs when the catalog has no product media', function () {
        var placeholderProduct = createProduct({
            ID: 'SKU-NO-IMAGE'
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return placeholderProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: createSiteCurrent({
                    coveoProductImagePlaceholderUrl: 'https://example.com/images/placeholder-product.jpg',
                    coveoProductThumbnailPlaceholderUrl: 'https://example.com/images/placeholder-thumb.jpg'
                })
            },
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-NO-IMAGE');

        assert.lengthOf(exports, 1);
        assert.deepEqual(exports[0].ec_images, [
            'https://example.com/images/placeholder-product.jpg'
        ]);
        assert.deepEqual(exports[0].ec_thumbnails, [
            'https://example.com/images/placeholder-thumb.jpg'
        ]);
    });

    it('uses configured image view type order when the catalog does not use large and medium', function () {
        var originalOnlyProduct = createProduct({
            ID: 'SKU-ORIGINAL',
            images: {
                original: [
                    'https://example.com/images/SKU-ORIGINAL/original-1.jpg',
                    'https://example.com/images/SKU-ORIGINAL/original-2.jpg'
                ]
            }
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return originalOnlyProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: createSiteCurrent({
                    coveoProductImageViewTypes: 'large, medium, original',
                    coveoProductThumbnailViewTypes: 'medium; large; original'
                })
            },
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-ORIGINAL');

        assert.lengthOf(exports, 1);
        assert.deepEqual(exports[0].ec_images, [
            'https://example.com/images/SKU-ORIGINAL/original-1.jpg',
            'https://example.com/images/SKU-ORIGINAL/original-2.jpg'
        ]);
        assert.deepEqual(exports[0].ec_thumbnails, [
            'https://example.com/images/SKU-ORIGINAL/original-1.jpg',
            'https://example.com/images/SKU-ORIGINAL/original-2.jpg'
        ]);
    });

    it('exports grouped products and variants with modern commerce identifiers', function () {
        var masterProduct = createProduct({
            ID: 'MASTER-1',
            master: true
        });
        var redVariantSmall = createProduct({
            ID: 'MASTER-1-RED-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'small'
            },
            images: {
                large: [
                    'https://example.com/images/MASTER-1-RED-S/large-1.jpg',
                    'https://example.com/images/MASTER-1-RED-S/large-2.jpg'
                ],
                medium: [
                    'https://example.com/images/MASTER-1-RED-S/medium-1.jpg'
                ]
            }
        });
        var redVariantMedium = createProduct({
            ID: 'MASTER-1-RED-M',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'medium'
            }
        });
        var blueVariantSmall = createProduct({
            ID: 'MASTER-1-BLUE-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'blue',
                size: 'small'
            }
        });

        masterProduct.variants = createArrayWrapper([
            redVariantSmall,
            redVariantMedium,
            blueVariantSmall
        ]);

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/util/ArrayList': function ArrayList(values) {
                return {
                    toArray: function () {
                        return values;
                    }
                };
            },
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return masterProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('MASTER-1', false, {
            catalogStructureMode: 'product_variant'
        });
        var products = exports.filter(function (item) {
            return item.objecttype === 'Product';
        });
        var variants = exports.filter(function (item) {
            return item.objecttype === 'Variant';
        });

        assert.lengthOf(products, 2);
        assert.lengthOf(variants, 3);
        assert.sameMembers(products.map(function (item) {
            return item.ec_product_id;
        }), ['MASTER-1-red', 'MASTER-1-blue']);
        assert.isDefined(products.find(function (item) {
            return item.objecttype === 'Product'
                && item.ec_product_id === 'MASTER-1-red'
                && item.permanentid === 'MASTER-1-red'
                && item.language === 'en'
                && item.ec_name === 'Name MASTER-1-RED-S'
                && item.ec_description === '<html><body>Long Description</body></html>'
                && item.ec_shortdesc === 'Short Description'
                && item.ec_price === 99
                && item.ec_thumbnails[0] === 'https://example.com/images/MASTER-1-RED-S/medium-1.jpg'
                && !('ec_sfraquickview' in item)
                && !('ec_sgquickview' in item)
                && item.ec_item_group_id === 'MASTER-1';
        }));
        assert.isDefined(variants.find(function (item) {
            return item.objecttype === 'Variant'
                && item.ec_product_id === 'MASTER-1-red'
                && item.ec_variant_id === 'MASTER-1-RED-S'
                && item.permanentid === 'MASTER-1-RED-S'
                && item.language === 'en'
                && item.ec_name === 'Name MASTER-1-RED-S'
                && item.ec_sku === 'MASTER-1-RED-S';
        }));
        assert.isDefined(variants.find(function (item) {
            return item.objecttype === 'Variant'
                && item.ec_product_id === 'MASTER-1-blue'
                && item.ec_variant_id === 'MASTER-1-BLUE-S'
                && item.permanentid === 'MASTER-1-BLUE-S'
                && item.language === 'en'
                && item.ec_name === 'Name MASTER-1-BLUE-S'
                && item.ec_sku === 'MASTER-1-BLUE-S';
        }));
    });

    it('exports a direct variant as one consolidated Product row in product_only mode', function () {
        var masterProduct = createProduct({
            ID: 'MASTER-1',
            master: true
        });
        var variantProduct = createProduct({
            ID: 'MASTER-1-RED-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'small'
            }
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return variantProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('MASTER-1-RED-S', false, {
            catalogStructureMode: 'product_only'
        });

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].objecttype, 'Product');
        assert.strictEqual(exports[0].ec_product_id, 'MASTER-1-RED-S');
        assert.strictEqual(exports[0].permanentid, 'MASTER-1-RED-S');
        assert.strictEqual(exports[0].ec_sku, 'MASTER-1-RED-S');
        assert.strictEqual(exports[0].ec_item_group_id, 'MASTER-1');
        assert.strictEqual(exports[0].documentId, 'https://example.com/Product-Show?pid=MASTER-1-RED-S');
        assert.strictEqual(exports[0].ec_color, 'RED');
        assert.strictEqual(exports[0].ec_size, 'SMALL');
        assert.notProperty(exports[0], 'ec_variant_id');
    });

    it('exports one Product row per variant SKU for masters in product_only mode', function () {
        var masterProduct = createProduct({
            ID: 'MASTER-1',
            master: true
        });
        var redVariantSmall = createProduct({
            ID: 'MASTER-1-RED-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'small'
            }
        });
        var redVariantMedium = createProduct({
            ID: 'MASTER-1-RED-M',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'medium'
            }
        });
        var blueVariantSmall = createProduct({
            ID: 'MASTER-1-BLUE-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'blue',
                size: 'small'
            }
        });

        masterProduct.variants = createArrayWrapper([
            redVariantSmall,
            redVariantMedium,
            blueVariantSmall
        ]);

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return masterProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('MASTER-1', false, {
            catalogStructureMode: 'product_only'
        });

        assert.lengthOf(exports, 3);
        assert.sameMembers(exports.map(function (item) {
            return item.objecttype;
        }), ['Product', 'Product', 'Product']);
        assert.sameMembers(exports.map(function (item) {
            return item.ec_product_id;
        }), ['MASTER-1-RED-S', 'MASTER-1-RED-M', 'MASTER-1-BLUE-S']);
        exports.forEach(function (item) {
            assert.strictEqual(item.permanentid, item.ec_product_id);
            assert.strictEqual(item.ec_sku, item.ec_product_id);
            assert.strictEqual(item.ec_item_group_id, 'MASTER-1');
            assert.notProperty(item, 'ec_variant_id');
        });
    });

    it('applies units-sold metrics to grouped products and exact matching variants', function () {
        var capturedMetricCalls = [];
        var masterProduct = createProduct({
            ID: 'MASTER-2',
            master: true
        });
        var redVariantSmall = createProduct({
            ID: '1000879',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'small'
            }
        });
        var redVariantMedium = createProduct({
            ID: '1000880',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'medium'
            }
        });

        masterProduct.variants = createArrayWrapper([
            redVariantSmall,
            redVariantMedium
        ]);

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return masterProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function (payload, metricContext) {
                    capturedMetricCalls.push({
                        documentId: payload.documentId,
                        objecttype: payload.objecttype,
                        aliases: metricContext.aliases
                    });

                    if (payload.objecttype === 'Product') {
                        payload.ec_units_sold_90d = 5;
                    }

                    if (payload.objecttype === 'Variant' && payload.ec_variant_id === '1000879') {
                        payload.ec_units_sold_90d = 2;
                    }
                }
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('MASTER-2', false, {
            catalogStructureMode: 'product_variant'
        });
        var productExport = exports.find(function (item) {
            return item.objecttype === 'Product';
        });
        var matchingVariant = exports.find(function (item) {
            return item.objecttype === 'Variant' && item.ec_variant_id === '1000879';
        });
        var otherVariant = exports.find(function (item) {
            return item.objecttype === 'Variant' && item.ec_variant_id === '1000880';
        });

        assert.strictEqual(productExport.ec_units_sold_90d, 5);
        assert.strictEqual(matchingVariant.ec_units_sold_90d, 2);
        assert.notProperty(otherVariant, 'ec_units_sold_90d');
        assert.deepEqual(capturedMetricCalls[0].aliases, ['MASTER-2-red', '1000879', '1000880']);
        assert.deepEqual(capturedMetricCalls[1].aliases, ['1000879']);
    });

    it('exports all valid category hierarchies while preserving the primary hierarchy separately', function () {
        var menCategory = createCategory('men', 'Men');
        var shoesCategory = createCategory('men-shoes', 'Shoes', {
            parent: menCategory
        });
        var saleCategory = createCategory('sale', 'Sale');
        var clearanceCategory = createCategory('sale-clearance', 'Clearance', {
            parent: saleCategory
        });
        var offlineCategory = createCategory('offline', 'Offline', {
            online: false
        });
        var standaloneProduct = createProduct({
            ID: 'SKU-CAT',
            primaryCategory: shoesCategory,
            categories: [
                clearanceCategory,
                shoesCategory,
                clearanceCategory,
                offlineCategory
            ]
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/util/ArrayList': function ArrayList(values) {
                return {
                    toArray: function () {
                        return values;
                    }
                };
            },
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return standaloneProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-CAT');

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].ec_category, 'Men;Men|Shoes;Sale;Sale|Clearance');
        assert.strictEqual(exports[0].ec_primary_category, 'Men;Men|Shoes');
    });

    it('uses the union of variant and master category assignments for grouped product exports', function () {
        var apparelCategory = createCategory('apparel', 'Apparel');
        var menCategory = createCategory('apparel-men', 'Men', {
            parent: apparelCategory
        });
        var jacketsCategory = createCategory('apparel-men-jackets', 'Jackets', {
            parent: menCategory
        });
        var newArrivalsCategory = createCategory('new-arrivals', 'New Arrivals');
        var rainwearCategory = createCategory('new-arrivals-rainwear', 'Rainwear', {
            parent: newArrivalsCategory
        });
        var masterProduct = createProduct({
            ID: 'MASTER-CAT',
            master: true,
            primaryCategory: jacketsCategory,
            categories: [jacketsCategory]
        });
        var variantProduct = createProduct({
            ID: 'MASTER-CAT-BLUE-S',
            variant: true,
            masterProduct: masterProduct,
            primaryCategory: rainwearCategory,
            categories: [rainwearCategory],
            custom: {
                color: 'blue',
                size: 'small'
            }
        });

        masterProduct.variants = createArrayWrapper([variantProduct]);

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/util/ArrayList': function ArrayList(values) {
                return {
                    toArray: function () {
                        return values;
                    }
                };
            },
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return masterProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('MASTER-CAT', false, {
            catalogStructureMode: 'product_variant'
        });
        var productExport = exports.filter(function (item) {
            return item.objecttype === 'Product';
        })[0];

        assert.strictEqual(productExport.ec_category, 'Apparel;Apparel|Men;Apparel|Men|Jackets;New Arrivals;New Arrivals|Rainwear');
        assert.strictEqual(productExport.ec_primary_category, 'Apparel;Apparel|Men;Apparel|Men|Jackets');
    });

    it('uses the explicit target language when a multi-target export context is provided', function () {
        var standaloneProduct = createProduct({
            ID: 'SKU-1'
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/util/ArrayList': function ArrayList(values) {
                return {
                    toArray: function () {
                        return values;
                    }
                };
            },
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return standaloneProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-1', false, {
            locale: 'fr_CA',
            language: 'fr'
        });

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].language, 'fr');
        assert.strictEqual(exports[0].ec_name, 'Name SKU-1');
    });

    it('adds alternate localized Product fields and only alternate names to Variants', function () {
        var master = createProduct({
            ID: 'MASTER-I18N',
            master: true
        });
        var variant = createProduct({
            ID: 'SKU-I18N',
            variant: true,
            masterProduct: master,
            custom: {
                color: 'black',
                size: 'm'
            }
        });
        var localizedValues = {
            en_CA: {
                name: 'Dog Food',
                shortDescription: 'English short',
                longDescription: 'English long'
            },
            fr_CA: {
                name: 'Nourriture pour chiens',
                shortDescription: 'Description courte',
                longDescription: 'Description longue'
            }
        };
        var localeChanges = [];

        ['name', 'shortDescription', 'longDescription'].forEach(function (propertyName) {
            Object.defineProperty(variant, propertyName, {
                configurable: true,
                get: function () {
                    var value = localizedValues[global.request.locale][propertyName];
                    return propertyName === 'name' ? value : {
                        source: value
                    };
                }
            });
        });
        global.request = {
            locale: 'en_CA',
            setLocale: function (locale) {
                localeChanges.push(locale);
                this.locale = locale;
                return true;
            }
        };

        var generator = createGeneratorForProduct(variant);
        var exports = generator.processProducts('SKU-I18N', false, {
            locale: 'en_CA',
            language: 'en',
            catalogStructureMode: 'product_variant',
            alternateLocalizations: [{
                locale: 'fr_CA',
                language: 'fr',
                nameField: 'ec_name_fr',
                descriptionField: 'ec_description_fr',
                shortDescriptionField: 'ec_shortdesc_fr'
            }]
        });
        var productExport = exports.filter(function (item) {
            return item.objecttype === 'Product';
        })[0];
        var variantExport = exports.filter(function (item) {
            return item.objecttype === 'Variant';
        })[0];

        assert.strictEqual(productExport.language, 'en');
        assert.strictEqual(productExport.ec_name, 'Dog Food');
        assert.strictEqual(productExport.ec_name_fr, 'Nourriture pour chiens');
        assert.strictEqual(productExport.ec_description_fr, '<html><body>Description longue</body></html>');
        assert.strictEqual(productExport.ec_shortdesc_fr, 'Description courte');
        assert.strictEqual(variantExport.ec_name_fr, 'Nourriture pour chiens');
        assert.notProperty(variantExport, 'ec_description_fr');
        assert.notProperty(variantExport, 'ec_shortdesc_fr');
        assert.deepEqual(localeChanges, ['fr_CA', 'en_CA']);
        assert.strictEqual(global.request.locale, 'en_CA');

        var productOnlyExports = generator.processProducts('SKU-I18N', false, {
            locale: 'en_CA',
            language: 'en',
            catalogStructureMode: 'product_only',
            alternateLocalizations: [{
                locale: 'fr_CA',
                language: 'fr',
                nameField: 'ec_name_fr',
                descriptionField: 'ec_description_fr',
                shortDescriptionField: 'ec_shortdesc_fr'
            }]
        });

        assert.lengthOf(productOnlyExports, 1);
        assert.strictEqual(productOnlyExports[0].objecttype, 'Product');
        assert.strictEqual(productOnlyExports[0].ec_name_fr, 'Nourriture pour chiens');
        assert.strictEqual(productOnlyExports[0].ec_shortdesc_fr, 'Description courte');
        assert.strictEqual(global.request.locale, 'en_CA');
    });

    it('propagates alternate localization failures even in legacy export mode', function () {
        var product = createProduct({
            ID: 'SKU-I18N-FAIL'
        });
        var targetHelper = createExportTargetHelperStub();

        targetHelper.withRequestLocale = function () {
            throw new Error('locale unavailable');
        };

        var generator = createGeneratorForProduct(product, {
            exportTargetHelper: targetHelper
        });

        assert.throws(function () {
            generator.processProducts('SKU-I18N-FAIL', false, {
                catalogStructureMode: 'product_only',
                productEligibilityMode: 'legacy',
                alternateLocalizations: [{
                    locale: 'fr_CA',
                    language: 'fr',
                    nameField: 'ec_name_fr',
                    descriptionField: 'ec_description_fr',
                    shortDescriptionField: 'ec_shortdesc_fr'
                }]
            });
        }, /Unable to resolve alternate locale fr_CA.*locale unavailable/);
    });

    it('preserves full HTML documents in longDescription without double wrapping', function () {
        var standaloneProduct = createProduct({
            ID: 'SKU-HTML',
            longDescription: '<html><body><p>HTML Description</p></body></html>'
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return standaloneProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-HTML');

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].ec_description, '<html><body><p>HTML Description</p></body></html>');
    });

    it('uses shortDescription as the HTML body when longDescription is empty', function () {
        var standaloneProduct = createProduct({
            ID: 'SKU-SHORT-BODY',
            longDescription: '',
            shortDescription: 'Short Description Body'
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return standaloneProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/object/ObjectAttributeDefinition': {},
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-SHORT-BODY');

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].ec_description, '<html><body>Short Description Body</body></html>');
        assert.strictEqual(exports[0].ec_shortdesc, 'Short Description Body');
    });

    it('exports base and promotional prices separately when a discounted sales price is active', function () {
        var discountedProduct = createProduct({
            ID: 'SKU-PROMO',
            listPrice: 120,
            salesPrice: 89
        });

        var generator = proxyquire(path.resolve(__dirname, '../../../../cartridges/int_coveo/cartridge/scripts/generators/productRequestGenerator'), {
            'dw/catalog/CatalogMgr': {
                getCategory: function () {
                    return null;
                }
            },
            'dw/catalog/ProductMgr': {
                getProduct: function () {
                    return discountedProduct;
                }
            },
            '*/cartridge/scripts/utils/coveoConstant': {
                COVEO_CONSTANTS: {
                    EXTENSION: '.html',
                    MODEL: 'Authentic',
                    OBJECT_TYPE_PRODUCT: 'Product',
                    OBJECT_TYPE_VARIANT: 'Variant'
                }
            },
            '*/cartridge/scripts/helper/exportTargetHelper': createExportTargetHelperStub(),
            '*/cartridge/scripts/helper/productEligibilityHelper': createProductEligibilityHelperStub(),
            '*/cartridge/scripts/helper/fieldMappingHelper': {
                applyFieldMappings: function (payload, product) {
                    payload.ec_name = product.name;
                    return payload;
                }
            },
            '*/cartridge/scripts/helper/purchaseMetricHelper': {
                applyPurchaseMetrics: function () {}
            },
            'dw/system/Logger': {
                getLogger: function () {
                    return {
                        error: function () {}
                    };
                }
            },
            'dw/system/Site': {
                current: {
                    defaultLocale: 'en_CA'
                }
            },
            'dw/web/URLUtils': {
                abs: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                },
                url: function (route, key, pid) { // eslint-disable-line no-unused-vars
                    return buildUrl(route, pid);
                }
            }
        });

        var exports = generator.processProducts('SKU-PROMO');

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].ec_price, 120);
        assert.strictEqual(exports[0].ec_promo_price, 89);
    });

    it('exports only eligible master variants in product_only mode', function () {
        var masterProduct = createProduct({
            ID: 'MASTER-ELIGIBILITY',
            master: true,
            searchable: false
        });
        var eligibleVariant = createProduct({
            ID: 'ELIGIBLE-SKU',
            variant: true,
            masterProduct: masterProduct
        });
        var offlineVariant = createProduct({
            ID: 'OFFLINE-SKU',
            variant: true,
            masterProduct: masterProduct,
            online: false
        });
        var unsearchableVariant = createProduct({
            ID: 'UNSEARCHABLE-SKU',
            variant: true,
            masterProduct: masterProduct,
            searchable: false
        });

        masterProduct.variants = createArrayWrapper([
            eligibleVariant,
            offlineVariant,
            unsearchableVariant
        ]);

        var generator = createGeneratorForProduct(masterProduct);
        var exports = generator.processProducts('MASTER-ELIGIBILITY', false, {
            catalogStructureMode: 'product_only',
            productEligibilityMode: 'online_and_searchable'
        });

        assert.lengthOf(exports, 1);
        assert.strictEqual(exports[0].ec_product_id, 'ELIGIBLE-SKU');
    });

    it('builds product_variant groups from eligible variants only', function () {
        var masterProduct = createProduct({
            ID: 'MASTER-GROUP',
            master: true
        });
        var eligibleVariant = createProduct({
            ID: 'MASTER-GROUP-RED-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'small'
            }
        });
        var offlineVariant = createProduct({
            ID: 'MASTER-GROUP-RED-M',
            variant: true,
            masterProduct: masterProduct,
            online: false,
            custom: {
                color: 'red',
                size: 'medium'
            }
        });

        masterProduct.variants = createArrayWrapper([offlineVariant, eligibleVariant]);

        var generator = createGeneratorForProduct(masterProduct);
        var exports = generator.processProducts('MASTER-GROUP', false, {
            catalogStructureMode: 'product_variant',
            productEligibilityMode: 'online_and_searchable'
        });

        assert.lengthOf(exports, 2);
        assert.strictEqual(exports[0].documentId, 'https://example.com/Product-Show?pid=MASTER-GROUP-RED-S');
        assert.strictEqual(exports[1].ec_variant_id, 'MASTER-GROUP-RED-S');
    });

    it('omits standalone products and variants whose parent master is ineligible', function () {
        var offlineStandalone = createProduct({
            ID: 'OFFLINE-STANDALONE',
            online: false
        });
        var offlineMaster = createProduct({
            ID: 'OFFLINE-MASTER',
            master: true,
            online: false,
            searchable: false
        });
        var eligibleVariant = createProduct({
            ID: 'CHILD-SKU',
            variant: true,
            masterProduct: offlineMaster
        });
        var context = {
            catalogStructureMode: 'product_only',
            productEligibilityMode: 'online_and_searchable'
        };

        offlineMaster.variants = createArrayWrapper([eligibleVariant]);

        assert.deepEqual(createGeneratorForProduct(offlineStandalone).processProducts('OFFLINE-STANDALONE', false, context), []);
        assert.deepEqual(createGeneratorForProduct(offlineMaster).processProducts('OFFLINE-MASTER', false, context), []);
        assert.deepEqual(createGeneratorForProduct(eligibleVariant).processProducts('CHILD-SKU', false, context), []);
    });

    it('propagates payload generation failures for manifest-enabled modes', function () {
        var failingProduct = createProduct({
            ID: 'FAILING-SKU'
        });
        var generator;

        failingProduct.getImage = function () {
            throw new Error('catalog media unavailable');
        };
        generator = createGeneratorForProduct(failingProduct);

        assert.throws(function () {
            generator.processProducts('FAILING-SKU', false, {
                catalogStructureMode: 'product_only',
                productEligibilityMode: 'online_and_searchable'
            });
        }, /catalog media unavailable/);
    });

    it('builds a deterministic standalone descriptor with the exact generated document id', function () {
        var standaloneProduct = createProduct({
            ID: 'DESCRIPTOR-SKU',
            creationDate: new Date('2026-08-01T10:00:00.000Z'),
            lastModified: new Date('2026-09-01T12:30:00.000Z')
        });
        var generator = createGeneratorForProduct(standaloneProduct);
        var context = {
            catalogStructureMode: 'product_only',
            productEligibilityMode: 'online_and_searchable'
        };
        var originalGetImage = standaloneProduct.getImage;
        var originalGetImages = standaloneProduct.getImages;
        standaloneProduct.getImage = function () {
            throw new Error('descriptor resolved a product image');
        };
        standaloneProduct.getImages = function () {
            throw new Error('descriptor resolved product images');
        };
        var firstDescriptor = generator.buildRootDescriptor('DESCRIPTOR-SKU', context);
        var secondDescriptor = generator.buildRootDescriptor('DESCRIPTOR-SKU', context);
        standaloneProduct.getImage = originalGetImage;
        standaloneProduct.getImages = originalGetImages;
        var exports = generator.processProducts('DESCRIPTOR-SKU', false, context);

        assert.strictEqual(firstDescriptor.descriptorSchemaVersion, 1);
        assert.strictEqual(firstDescriptor.rootId, 'DESCRIPTOR-SKU');
        assert.strictEqual(firstDescriptor.rootType, 'standalone');
        assert.strictEqual(firstDescriptor.modifiedAt, '2026-09-01T12:30:00.000Z');
        assert.deepEqual(firstDescriptor.documentIds, exports.map(function (item) {
            return item.documentId;
        }).sort());
        assert.deepEqual(firstDescriptor, secondDescriptor);
        assert.match(firstDescriptor.modificationSignature, /^[0-9a-f]{64}$/);
        assert.match(firstDescriptor.eligibilitySignature, /^[0-9a-f]{64}$/);
        assert.match(firstDescriptor.ownershipSignature, /^[0-9a-f]{64}$/);
    });

    it('matches master Product and Variant identities in both catalog structures', function () {
        var masterProduct = createProduct({
            ID: 'DESCRIPTOR-MASTER',
            master: true,
            searchable: false,
            lastModified: new Date('2026-09-01T00:00:00.000Z')
        });
        var redSmall = createProduct({
            ID: 'DESCRIPTOR-RED-S',
            variant: true,
            masterProduct: masterProduct,
            lastModified: new Date('2026-09-02T00:00:00.000Z'),
            custom: {
                color: 'red',
                size: 'small'
            }
        });
        var redMedium = createProduct({
            ID: 'DESCRIPTOR-RED-M',
            variant: true,
            masterProduct: masterProduct,
            creationDate: new Date('2026-09-03T00:00:00.000Z'),
            custom: {
                color: 'red',
                size: 'medium'
            }
        });
        var blueSmall = createProduct({
            ID: 'DESCRIPTOR-BLUE-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'blue',
                size: 'small'
            }
        });
        var generator;

        masterProduct.variants = createArrayWrapper([redSmall, redMedium, blueSmall]);
        generator = createGeneratorForProduct(masterProduct);

        ['product_only', 'product_variant'].forEach(function (catalogStructureMode) {
            var context = {
                catalogStructureMode: catalogStructureMode,
                productEligibilityMode: 'online_and_searchable'
            };
            var descriptor = generator.buildRootDescriptor('DESCRIPTOR-MASTER', context);
            var exports = generator.processProducts('DESCRIPTOR-MASTER', false, context);

            assert.strictEqual(descriptor.rootType, 'master');
            assert.strictEqual(descriptor.modifiedAt, '2026-09-03T00:00:00.000Z');
            assert.deepEqual(descriptor.documentIds, exports.map(function (item) {
                return item.documentId;
            }).sort());
        });
    });

    it('changes only the descriptor signatures affected by timestamp, eligibility, and structure changes', function () {
        var masterProduct = createProduct({
            ID: 'SIGNATURE-MASTER',
            master: true,
            lastModified: new Date('2026-09-01T00:00:00.000Z')
        });
        var variantProduct = createProduct({
            ID: 'SIGNATURE-RED-S',
            variant: true,
            masterProduct: masterProduct,
            lastModified: new Date('2026-09-02T00:00:00.000Z'),
            custom: {
                color: 'red',
                size: 'small'
            }
        });
        var context = {
            catalogStructureMode: 'product_only',
            productEligibilityMode: 'online_and_searchable'
        };
        var generator;
        var baseline;
        var timestampChanged;
        var relationshipChanged;
        var eligibilityChanged;
        var structureChanged;

        masterProduct.variants = createArrayWrapper([variantProduct]);
        generator = createGeneratorForProduct(masterProduct);
        baseline = generator.buildRootDescriptor('SIGNATURE-MASTER', context);

        variantProduct.lastModified = new Date('2026-09-03T00:00:00.000Z');
        timestampChanged = generator.buildRootDescriptor('SIGNATURE-MASTER', context);
        assert.notStrictEqual(timestampChanged.modificationSignature, baseline.modificationSignature);
        assert.strictEqual(timestampChanged.eligibilitySignature, baseline.eligibilitySignature);
        assert.strictEqual(timestampChanged.ownershipSignature, baseline.ownershipSignature);

        variantProduct.masterProduct = createProduct({
            ID: 'MOVED-MASTER',
            master: true
        });
        relationshipChanged = generator.buildRootDescriptor('SIGNATURE-MASTER', context);
        assert.notStrictEqual(relationshipChanged.modificationSignature, timestampChanged.modificationSignature);
        variantProduct.masterProduct = masterProduct;

        variantProduct.online = false;
        eligibilityChanged = generator.buildRootDescriptor('SIGNATURE-MASTER', context);
        assert.notStrictEqual(eligibilityChanged.eligibilitySignature, timestampChanged.eligibilitySignature);
        assert.notStrictEqual(eligibilityChanged.ownershipSignature, timestampChanged.ownershipSignature);
        assert.deepEqual(eligibilityChanged.documentIds, []);

        variantProduct.online = true;
        structureChanged = generator.buildRootDescriptor('SIGNATURE-MASTER', {
            catalogStructureMode: 'product_variant',
            productEligibilityMode: 'online_and_searchable'
        });
        assert.strictEqual(structureChanged.modificationSignature, timestampChanged.modificationSignature);
        assert.notStrictEqual(structureChanged.eligibilitySignature, timestampChanged.eligibilitySignature);
        assert.notStrictEqual(structureChanged.ownershipSignature, timestampChanged.ownershipSignature);
    });

    it('generates exact descriptor identities with one ProductMgr lookup', function () {
        var lookupCount = 0;
        var masterProduct = createProduct({
            ID: 'ATOMIC-MASTER',
            master: true
        });
        var redVariant = createProduct({
            ID: 'ATOMIC-RED-S',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'red',
                size: 'small'
            }
        });
        var blueVariant = createProduct({
            ID: 'ATOMIC-BLUE-M',
            variant: true,
            masterProduct: masterProduct,
            custom: {
                color: 'blue',
                size: 'medium'
            }
        });
        var generator;
        var generated;
        var identities;

        masterProduct.variants = createArrayWrapper([redVariant, blueVariant]);
        generator = createGeneratorForProduct(masterProduct, {
            onProductLookup: function (rootId) {
                lookupCount += 1;
                assert.strictEqual(rootId, 'ATOMIC-MASTER');
            }
        });

        generated = generator.generateRoot('ATOMIC-MASTER', false, {
            catalogStructureMode: 'product_variant',
            productEligibilityMode: 'online_and_searchable'
        });
        identities = generated.items.map(function (item) {
            return {
                documentId: item.documentId,
                objecttype: item.objecttype,
                productId: item.ec_product_id,
                variantId: item.ec_variant_id || ''
            };
        });

        assert.strictEqual(lookupCount, 1);
        assert.deepEqual(generated.descriptor.documentIds, generated.items.map(function (item) {
            return item.documentId;
        }).sort());
        assert.deepEqual(identities, [{
            documentId: 'https://example.com/Product-Show?pid=ATOMIC-RED-S',
            objecttype: 'Product',
            productId: 'ATOMIC-MASTER-red',
            variantId: ''
        }, {
            documentId: 'https://example.com/Product-Show?pid=sATOMIC-RED-S',
            objecttype: 'Variant',
            productId: 'ATOMIC-MASTER-red',
            variantId: 'ATOMIC-RED-S'
        }, {
            documentId: 'https://example.com/Product-Show?pid=ATOMIC-BLUE-M',
            objecttype: 'Product',
            productId: 'ATOMIC-MASTER-blue',
            variantId: ''
        }, {
            documentId: 'https://example.com/Product-Show?pid=sATOMIC-BLUE-M',
            objecttype: 'Variant',
            productId: 'ATOMIC-MASTER-blue',
            variantId: 'ATOMIC-BLUE-M'
        }]);
    });

    it('rejects a root whose state changes during generation', function () {
        var product = createProduct({
            ID: 'CHANGING-SKU',
            lastModified: new Date('2026-09-01T00:00:00.000Z')
        });
        var mutated = false;
        var generator = createGeneratorForProduct(product, {
            applyFieldMappings: function () {
                if (!mutated) {
                    mutated = true;
                    product.lastModified = new Date('2026-09-02T00:00:00.000Z');
                }
            }
        });

        assert.throws(function () {
            generator.generateRoot('CHANGING-SKU', true, {
                catalogStructureMode: 'product_only',
                productEligibilityMode: 'online_and_searchable'
            });
        }, /modificationSignature differs/);
    });

    it('rejects generated document ids that differ from the descriptor', function () {
        var product = createProduct({
            ID: 'IDENTITY-SKU'
        });
        var generator = createGeneratorForProduct(product, {
            applyFieldMappings: function (payload) {
                payload.documentId = 'https://example.com/unexpected';
            }
        });

        assert.throws(function () {
            generator.generateRoot('IDENTITY-SKU', false, {
                catalogStructureMode: 'product_only',
                productEligibilityMode: 'online_and_searchable'
            });
        }, /generated documentIds that differ from its descriptor/);
    });
});
