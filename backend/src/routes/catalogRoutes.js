import { Router } from 'express';
import validate from '../middleware/validate.js';
import { productListQuery, slugParams, productReviewsQuery } from '../validators/catalog.js';
import { vendorListQuery, vendorPublicQuery } from '../validators/vendor.js';
import {
  listProducts,
  listCategories,
  getCategoryBySlug,
  getProductBySlug,
  listPublicVendors,
  getPublicVendor,
  getPublicSettings,
  suggestProducts,
} from '../controllers/catalogController.js';
import { listProductReviews } from '../controllers/reviewController.js';

const router = Router();

router.get('/products', validate({ query: productListQuery }), listProducts);
router.get('/products/suggest', suggestProducts);
router.get('/products/:slug', validate(slugParams), getProductBySlug);
router.get('/products/:slug/reviews', validate({ params: slugParams.params, query: productReviewsQuery }), listProductReviews);

router.get('/categories', listCategories);
router.get('/categories/:slug', validate(slugParams), getCategoryBySlug);

router.get('/vendors', validate({ query: vendorListQuery }), listPublicVendors);
router.get('/vendors/:slug', validate({ params: slugParams.params, query: vendorPublicQuery }), getPublicVendor);

router.get('/settings/public', getPublicSettings);

export default router;
