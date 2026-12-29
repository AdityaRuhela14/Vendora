/**
 * OpenAPI 3 description of the Vendora API. Kept intentionally compact: every
 * route, auth requirement and error envelope is documented; request bodies are
 * described by their key fields. Interactive docs are served at /api/docs.
 */
const json = (schema) => ({ 'application/json': schema });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const ok = (description = 'Success') => ({ description, content: json({ type: 'object', properties: { success: { type: 'boolean', example: true }, data: { type: 'object' } } }) });
const err = (description) => ({ description, content: json(ref('Error')) });
const errors = (...codes) => Object.fromEntries(codes.map((c) => [String(c), err(c === 400 ? 'Validation or business rule error' : c === 401 ? 'Authentication required or invalid' : c === 403 ? 'Role or CSRF forbidden' : c === 404 ? 'Not found' : c === 409 ? 'State conflict' : 'Unexpected error')]));
const body = (properties, required = []) => ({ required: true, content: json({ type: 'object', required, properties }) });
const page = { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } };
const limit = { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } };
const idParam = (name = 'id') => ({ name, in: 'path', required: true, schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' } });
const pub = { security: [] };

export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Vendora Marketplace API',
    version: '1.0.0',
    description:
      'Multi-vendor e-commerce API. Authentication uses an httpOnly session cookie plus a double-submit CSRF header (X-CSRF-Token), or an `Authorization: Bearer <jwt>` header for API clients. All monetary amounts are integer paise. Errors use `{ success:false, error:{ code, message, details? }, requestId }`.',
  },
  servers: [{ url: '/api/v1', description: 'Versioned API' }],
  tags: [
    { name: 'Health' },
    { name: 'Auth & Profile' },
    { name: 'Catalogue' },
    { name: 'Cart & Checkout' },
    { name: 'Orders & Payments' },
    { name: 'Vendor' },
    { name: 'Admin' },
    { name: 'Webhooks' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: { type: 'apiKey', in: 'cookie', name: 'vendora_session' },
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      csrfHeader: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
    },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } },
          requestId: { type: 'string' },
        },
      },
      User: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, email: { type: 'string' }, role: { type: 'string', enum: ['customer', 'vendor', 'admin'] }, status: { type: 'string' } } },
      Address: { type: 'object', properties: { label: { type: 'string' }, fullName: { type: 'string' }, phone: { type: 'string' }, line1: { type: 'string' }, line2: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' }, postalCode: { type: 'string' }, country: { type: 'string' }, isDefault: { type: 'boolean' } } },
      CheckoutSession: {
        type: 'object',
        properties: {
          provider: { type: 'string' },
          isMock: { type: 'boolean', description: 'True only when the non-production test payment double is active' },
          keyId: { type: 'string' },
          providerOrderId: { type: 'string' },
          amount: { type: 'integer', description: 'paise' },
          currency: { type: 'string' },
          orderId: { type: 'string' },
          orderNumber: { type: 'string' },
          expiresAt: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
  security: [{ cookieAuth: [], csrfHeader: [] }, { bearerAuth: [] }],
  paths: {
    '/health': {
      get: { tags: ['Health'], summary: 'Liveness and dependency health', security: [], responses: { 200: ok('Healthy'), 503: ok('Unhealthy') } },
    },
    '/auth/register': {
      post: { tags: ['Auth & Profile'], summary: 'Register a customer account', security: [], requestBody: body({ name: { type: 'string' }, email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 8 } }, ['name', 'email', 'password']), responses: { 201: ok('Account created; session cookies set'), ...errors(400, 409) } },
    },
    '/auth/login': {
      post: { tags: ['Auth & Profile'], summary: 'Log in', security: [], requestBody: body({ email: { type: 'string' }, password: { type: 'string' } }, ['email', 'password']), responses: { 200: ok('Session cookies set; returns user and csrfToken'), ...errors(400, 401, 403, 429) } },
    },
    '/auth/logout': { post: { tags: ['Auth & Profile'], summary: 'Clear session cookies', security: [], responses: { 200: ok('Logged out') } } },
    '/auth/me': {
      get: { tags: ['Auth & Profile'], summary: 'Current user and vendor status', responses: { 200: ok(), ...errors(401) } },
      patch: { tags: ['Auth & Profile'], summary: 'Update profile name, phone or avatar', requestBody: body({ name: { type: 'string' }, phone: { type: 'string' }, avatarUrl: { type: 'string' } }), responses: { 200: ok(), ...errors(400, 401) } },
    },
    '/auth/change-password': { post: { tags: ['Auth & Profile'], summary: 'Change password', requestBody: body({ currentPassword: { type: 'string' }, newPassword: { type: 'string' } }, ['currentPassword', 'newPassword']), responses: { 200: ok(), ...errors(400, 401) } } },
    '/addresses': {
      get: { tags: ['Auth & Profile'], summary: 'List own addresses', responses: { 200: ok(), ...errors(401) } },
      post: { tags: ['Auth & Profile'], summary: 'Add an address', requestBody: body(ref('Address')), responses: { 201: ok(), ...errors(400, 401) } },
    },
    '/addresses/{id}': {
      patch: { tags: ['Auth & Profile'], summary: 'Update own address', parameters: [idParam()], responses: { 200: ok(), ...errors(400, 401, 404) } },
      delete: { tags: ['Auth & Profile'], summary: 'Delete own address', parameters: [idParam()], responses: { 200: ok(), ...errors(401, 404) } },
    },
    '/addresses/{id}/default': { patch: { tags: ['Auth & Profile'], summary: 'Set default address', parameters: [idParam()], responses: { 200: ok(), ...errors(401, 404) } } },
    '/products': {
      get: {
        tags: ['Catalogue'],
        summary: 'Search and browse published products',
        security: [],
        parameters: [
          page, limit,
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { type: 'string' }, description: 'Category id or slug' },
          { name: 'vendor', in: 'query', schema: { type: 'string' }, description: 'Vendor id or slug' },
          { name: 'minPrice', in: 'query', schema: { type: 'number' }, description: 'Rupees' },
          { name: 'maxPrice', in: 'query', schema: { type: 'number' }, description: 'Rupees' },
          { name: 'minRating', in: 'query', schema: { type: 'number' } },
          { name: 'inStock', in: 'query', schema: { type: 'boolean' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['newest', 'price_asc', 'price_desc', 'rating', 'popular', 'relevance'] } },
        ],
        responses: { 200: ok(), ...errors(400) },
      },
    },
    '/products/suggest': { get: { tags: ['Catalogue'], summary: 'Type-ahead suggestions', security: [], parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/products/{slug}': { get: { tags: ['Catalogue'], summary: 'Product detail with SKUs and approved reviews', security: [], parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: ok(), ...errors(404) } } },
    '/products/{slug}/reviews': { get: { tags: ['Catalogue'], summary: 'Approved reviews for a product', security: [], parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }, page, limit], responses: { 200: ok() } } },
    '/categories': { get: { tags: ['Catalogue'], summary: 'Active categories with published product counts', security: [], responses: { 200: ok() } } },
    '/categories/{slug}': { get: { tags: ['Catalogue'], summary: 'Category detail', security: [], parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: ok(), ...errors(404) } } },
    '/vendors': { get: { tags: ['Catalogue'], summary: 'Approved storefronts', security: [], parameters: [page, limit, { name: 'search', in: 'query', schema: { type: 'string' } }, { name: 'sort', in: 'query', schema: { type: 'string', enum: ['rating', 'newest', 'name'] } }], responses: { 200: ok() } } },
    '/vendors/{slug}': { get: { tags: ['Catalogue'], summary: 'Storefront profile and products', security: [], parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' } }, page, limit], responses: { 200: ok(), ...errors(404) } } },
    '/settings/public': { get: { tags: ['Catalogue'], summary: 'Public platform settings', security: [], responses: { 200: ok() } } },
    '/cart': {
      get: { tags: ['Cart & Checkout'], summary: 'Current cart with live prices and stock', responses: { 200: ok(), ...errors(401, 403) } },
      delete: { tags: ['Cart & Checkout'], summary: 'Clear cart', responses: { 200: ok() } },
    },
    '/cart/items': { post: { tags: ['Cart & Checkout'], summary: 'Add a SKU to the cart', requestBody: body({ skuId: { type: 'string' }, quantity: { type: 'integer', minimum: 1, maximum: 10 } }, ['skuId']), responses: { 201: ok(), ...errors(400, 409) } } },
    '/cart/items/{skuId}': {
      patch: { tags: ['Cart & Checkout'], summary: 'Change quantity', parameters: [idParam('skuId')], requestBody: body({ quantity: { type: 'integer', minimum: 1, maximum: 10 } }, ['quantity']), responses: { 200: ok(), ...errors(404, 409) } },
      delete: { tags: ['Cart & Checkout'], summary: 'Remove item', parameters: [idParam('skuId')], responses: { 200: ok() } },
    },
    '/cart/preview': { post: { tags: ['Cart & Checkout'], summary: 'Server-authoritative quote (pricing, shipping, tax, coupon)', requestBody: body({ couponCode: { type: 'string' } }), responses: { 200: ok(), ...errors(400) } } },
    '/checkout': {
      post: {
        tags: ['Cart & Checkout'],
        summary: 'Create a pending order with atomic stock reservation and payment session',
        description: 'Send an `Idempotency-Key` header (8–100 chars). Repeating the same key with the same cart returns the same pending order; a different cart is rejected with 409 IDEMPOTENCY_KEY_REUSED. Totals are always computed server-side.',
        parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string', minLength: 8, maxLength: 100 } }],
        requestBody: body({ addressId: { type: 'string' }, couponCode: { type: 'string' } }, ['addressId']),
        responses: { 201: ok('Pending order, payment session and totals'), ...errors(400, 401, 409, 429, 503) },
      },
    },
    '/payments/verify': {
      post: {
        tags: ['Orders & Payments'],
        summary: 'Verify a Razorpay checkout callback server-side and confirm the order',
        requestBody: body({ razorpay_order_id: { type: 'string' }, razorpay_payment_id: { type: 'string' }, razorpay_signature: { type: 'string' } }, ['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature']),
        responses: { 200: ok('Order confirmed; idempotent for repeated calls'), ...errors(400, 409, 429) },
      },
    },
    '/payments/test-simulate': { post: { tags: ['Orders & Payments'], summary: 'TEST ONLY — simulate a hosted checkout outcome (mock driver, non-production only; 404 otherwise)', requestBody: body({ providerOrderId: { type: 'string' }, outcome: { type: 'string', enum: ['captured', 'failed', 'underpaid'] } }, ['providerOrderId']), responses: { 200: ok(), ...errors(404) } } },
    '/orders': { get: { tags: ['Orders & Payments'], summary: 'List own orders', parameters: [page, limit, { name: 'status', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/orders/{id}': { get: { tags: ['Orders & Payments'], summary: 'Customer order detail with refunds and disputes', parameters: [idParam()], responses: { 200: ok(), ...errors(404) } } },
    '/orders/{id}/payment-session': { get: { tags: ['Orders & Payments'], summary: 'Get or refresh the provider checkout session for a pending order', parameters: [idParam()], responses: { 200: ok(), ...errors(409) } } },
    '/orders/{id}/cancel': { post: { tags: ['Orders & Payments'], summary: 'Cancel an unpaid pending order and release its reservation', parameters: [idParam()], responses: { 200: ok(), ...errors(409) } } },
    '/orders/{id}/invoice': { get: { tags: ['Orders & Payments'], summary: 'Download PDF receipt for a paid order', parameters: [idParam()], responses: { 200: { description: 'application/pdf' } } } },
    '/refunds': {
      get: { tags: ['Orders & Payments'], summary: 'List own refund requests', responses: { 200: ok() } },
      post: { tags: ['Orders & Payments'], summary: 'Request a refund for an eligible order group', requestBody: body({ orderId: { type: 'string' }, groupId: { type: 'string' }, reasonCategory: { type: 'string', enum: ['cancel', 'damaged', 'wrong_item', 'not_received', 'other'] }, reason: { type: 'string' } }, ['orderId', 'groupId', 'reasonCategory', 'reason']), responses: { 201: ok(), ...errors(400, 404) } },
    },
    '/disputes': {
      get: { tags: ['Orders & Payments'], summary: 'List own disputes', responses: { 200: ok() } },
      post: { tags: ['Orders & Payments'], summary: 'Open a dispute for a paid order group', requestBody: body({ orderId: { type: 'string' }, groupId: { type: 'string' }, subject: { type: 'string' }, description: { type: 'string' } }, ['orderId', 'groupId', 'subject', 'description']), responses: { 201: ok(), ...errors(400, 409) } },
    },
    '/reviews': { post: { tags: ['Orders & Payments'], summary: 'Review a paid, delivered/purchased item (moderated before publishing)', requestBody: body({ orderItemId: { type: 'string' }, rating: { type: 'integer', minimum: 1, maximum: 5 }, title: { type: 'string' }, comment: { type: 'string' } }, ['orderItemId', 'rating', 'title', 'comment']), responses: { 201: ok(), ...errors(403, 409) } } },
    '/reviews/mine': { get: { tags: ['Orders & Payments'], summary: 'List own reviews', responses: { 200: ok() } } },
    '/notifications': { get: { tags: ['Orders & Payments'], summary: 'List notifications', parameters: [page, limit, { name: 'unreadOnly', in: 'query', schema: { type: 'boolean' } }], responses: { 200: ok() } } },
    '/notifications/{id}/read': { patch: { tags: ['Orders & Payments'], summary: 'Mark a notification read', parameters: [idParam()], responses: { 200: ok() } } },
    '/notifications/read-all': { post: { tags: ['Orders & Payments'], summary: 'Mark all notifications read', responses: { 200: ok() } } },
    '/uploads': { post: { tags: ['Vendor'], summary: 'Upload images (multipart field "images", JPEG/PNG/WebP, max 5 MB each)', requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { images: { type: 'array', items: { type: 'string', format: 'binary' } }, folder: { type: 'string' } } } } } }, responses: { 201: ok(), ...errors(400, 401) } } },
    '/vendor/apply': { post: { tags: ['Vendor'], summary: 'Apply to become a vendor', requestBody: body({ businessName: { type: 'string' }, description: { type: 'string' }, email: { type: 'string' }, phone: { type: 'string' }, address: { type: 'object' }, categories: { type: 'array', items: { type: 'string' } } }, ['businessName', 'description', 'email', 'phone', 'address']), responses: { 201: ok(), ...errors(400, 409) } } },
    '/vendor/application': { get: { tags: ['Vendor'], summary: 'Get own vendor application/account status', responses: { 200: ok() } } },
    '/vendor/profile': {
      get: { tags: ['Vendor'], summary: 'Vendor profile', responses: { 200: ok(), ...errors(403) } },
      patch: { tags: ['Vendor'], summary: 'Update vendor profile', responses: { 200: ok(), ...errors(400, 403) } },
    },
    '/vendor/products': {
      get: { tags: ['Vendor'], summary: 'List own products', parameters: [page, limit], responses: { 200: ok() } },
      post: { tags: ['Vendor'], summary: 'Create product with SKUs (starts pending moderation)', responses: { 201: ok(), ...errors(400) } },
    },
    '/vendor/products/{id}': {
      get: { tags: ['Vendor'], summary: 'Get own product', parameters: [idParam()], responses: { 200: ok(), ...errors(404) } },
      patch: { tags: ['Vendor'], summary: 'Update own product', parameters: [idParam()], responses: { 200: ok(), ...errors(400, 404) } },
      delete: { tags: ['Vendor'], summary: 'Delete own product, or archive if order history exists', parameters: [idParam()], responses: { 200: ok() } },
    },
    '/vendor/products/{id}/skus': { post: { tags: ['Vendor'], summary: 'Add a SKU', parameters: [idParam()], responses: { 201: ok() } } },
    '/vendor/products/{id}/skus/{skuId}': {
      patch: { tags: ['Vendor'], summary: 'Update own SKU price/stock', parameters: [idParam(), idParam('skuId')], responses: { 200: ok(), ...errors(400, 404) } },
      delete: { tags: ['Vendor'], summary: 'Delete or deactivate own SKU', parameters: [idParam(), idParam('skuId')], responses: { 200: ok() } },
    },
    '/vendor/inventory': { get: { tags: ['Vendor'], summary: 'Inventory across own SKUs with low-stock flags', parameters: [page, limit, { name: 'lowStock', in: 'query', schema: { type: 'boolean' } }], responses: { 200: ok() } } },
    '/vendor/orders': { get: { tags: ['Vendor'], summary: 'Orders containing own fulfilment groups (scoped to own items only)', parameters: [page, limit, { name: 'status', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/vendor/orders/{id}': { get: { tags: ['Vendor'], summary: 'Own view of an order', parameters: [idParam()], responses: { 200: ok(), ...errors(404) } } },
    '/vendor/orders/{orderId}/groups/{groupId}/fulfilment': {
      patch: { tags: ['Vendor'], summary: 'Advance own fulfilment group (placed → processing → shipped → delivered)', parameters: [idParam('orderId'), idParam('groupId')], requestBody: body({ status: { type: 'string', enum: ['processing', 'shipped', 'delivered'] }, carrier: { type: 'string' }, trackingNumber: { type: 'string' }, trackingUrl: { type: 'string' }, note: { type: 'string' } }, ['status']), responses: { 200: ok(), ...errors(400, 404, 409) } },
    },
    '/vendor/analytics': { get: { tags: ['Vendor'], summary: 'Vendor sales analytics', parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }], responses: { 200: ok() } } },
    '/admin/analytics': { get: { tags: ['Admin'], summary: 'Platform KPIs, daily sales, top vendors/products', parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }], responses: { 200: ok(), ...errors(401, 403) } } },
    '/admin/queues': { get: { tags: ['Admin'], summary: 'Queue health and recent failed jobs', responses: { 200: ok(), ...errors(403) } } },
    '/admin/vendor-applications': { get: { tags: ['Admin'], summary: 'List vendor applications by status', parameters: [page, limit, { name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'approved', 'rejected', 'suspended'] } }], responses: { 200: ok() } } },
    '/admin/vendor-applications/{id}/approve': { post: { tags: ['Admin'], summary: 'Approve vendor application (promotes user role to vendor)', parameters: [idParam()], responses: { 200: ok(), ...errors(409) } } },
    '/admin/vendor-applications/{id}/reject': { post: { tags: ['Admin'], summary: 'Reject vendor application', parameters: [idParam()], requestBody: body({ reason: { type: 'string' } }, ['reason']), responses: { 200: ok() } } },
    '/admin/vendors': { get: { tags: ['Admin'], summary: 'List vendors', parameters: [page, limit], responses: { 200: ok() } } },
    '/admin/vendors/{id}/suspend': { post: { tags: ['Admin'], summary: 'Suspend a vendor (hides catalogue and blocks sales)', parameters: [idParam()], requestBody: body({ reason: { type: 'string' } }, ['reason']), responses: { 200: ok() } } },
    '/admin/vendors/{id}/reinstate': { post: { tags: ['Admin'], summary: 'Reinstate a suspended vendor', parameters: [idParam()], responses: { 200: ok() } } },
    '/admin/users': { get: { tags: ['Admin'], summary: 'List user accounts', parameters: [page, limit, { name: 'role', in: 'query', schema: { type: 'string' } }, { name: 'search', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/admin/users/{id}/status': { patch: { tags: ['Admin'], summary: 'Suspend or reactivate an account', parameters: [idParam()], requestBody: body({ status: { type: 'string', enum: ['active', 'suspended'] }, reason: { type: 'string' } }, ['status']), responses: { 200: ok() } } },
    '/admin/products': { get: { tags: ['Admin'], summary: 'List products for moderation', parameters: [page, limit, { name: 'moderationStatus', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/admin/products/{id}/moderate': { patch: { tags: ['Admin'], summary: 'Approve, flag or remove a product', parameters: [idParam()], requestBody: body({ moderationStatus: { type: 'string', enum: ['approved', 'flagged', 'removed'] }, note: { type: 'string' } }, ['moderationStatus']), responses: { 200: ok() } } },
    '/admin/categories': {
      get: { tags: ['Admin'], summary: 'List all categories', responses: { 200: ok() } },
      post: { tags: ['Admin'], summary: 'Create category', responses: { 201: ok() } },
    },
    '/admin/categories/{id}': { patch: { tags: ['Admin'], summary: 'Update category', parameters: [idParam()], responses: { 200: ok() } }, delete: { tags: ['Admin'], summary: 'Delete unused category', parameters: [idParam()], responses: { 200: ok(), ...errors(409) } } },
    '/admin/reviews': { get: { tags: ['Admin'], summary: 'List reviews for moderation', parameters: [page, limit, { name: 'status', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/admin/reviews/{id}/moderate': { patch: { tags: ['Admin'], summary: 'Approve or reject a review and recompute product rating', parameters: [idParam()], requestBody: body({ status: { type: 'string', enum: ['approved', 'rejected'] }, note: { type: 'string' } }, ['status']), responses: { 200: ok() } } },
    '/admin/coupons': { get: { tags: ['Admin'], summary: 'List coupons', responses: { 200: ok() } }, post: { tags: ['Admin'], summary: 'Create coupon (value in paise for fixed; percent 1–90)', responses: { 201: ok() } } },
    '/admin/coupons/{id}': { patch: { tags: ['Admin'], summary: 'Update coupon', parameters: [idParam()], responses: { 200: ok() } }, delete: { tags: ['Admin'], summary: 'Delete or deactivate redeemed coupon', parameters: [idParam()], responses: { 200: ok() } } },
    '/admin/orders': { get: { tags: ['Admin'], summary: 'List all orders', parameters: [page, limit], responses: { 200: ok() } } },
    '/admin/orders/{id}': { get: { tags: ['Admin'], summary: 'Full order detail', parameters: [idParam()], responses: { 200: ok() } } },
    '/admin/refunds': { get: { tags: ['Admin'], summary: 'List refund requests', parameters: [page, limit, { name: 'status', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/admin/refunds/{id}/approve': { post: { tags: ['Admin'], summary: 'Approve and process a refund through the payment provider (never exceeds captured amount)', parameters: [idParam()], responses: { 200: ok(), ...errors(409, 502, 503) } } },
    '/admin/refunds/{id}/reject': { post: { tags: ['Admin'], summary: 'Reject a requested refund', parameters: [idParam()], responses: { 200: ok() } } },
    '/admin/disputes': { get: { tags: ['Admin'], summary: 'List disputes', responses: { 200: ok() } } },
    '/admin/disputes/{id}': { patch: { tags: ['Admin'], summary: 'Update dispute status', parameters: [idParam()], requestBody: body({ status: { type: 'string', enum: ['under_review', 'resolved', 'rejected'] } }, ['status']), responses: { 200: ok() } } },
    '/admin/audit-logs': { get: { tags: ['Admin'], summary: 'Audit trail', parameters: [page, limit, { name: 'action', in: 'query', schema: { type: 'string' } }], responses: { 200: ok() } } },
    '/admin/settings': { get: { tags: ['Admin'], summary: 'Platform settings', responses: { 200: ok() } }, put: { tags: ['Admin'], summary: 'Update platform settings', responses: { 200: ok() } } },
    '/webhooks/razorpay': {
      post: {
        tags: ['Webhooks'],
        summary: 'Razorpay webhook receiver (HMAC-SHA256 over raw body in X-Razorpay-Signature)',
        description: 'Handles payment.captured, order.paid, payment.failed, refund.processed and refund.failed. Events are recorded in an idempotent ledger keyed by X-Razorpay-Event-Id / payload.id; duplicates are acknowledged without reprocessing.',
        security: [],
        parameters: [{ name: 'X-Razorpay-Signature', in: 'header', required: true, schema: { type: 'string' } }, { name: 'X-Razorpay-Event-Id', in: 'header', schema: { type: 'string' } }],
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { event: { type: 'string' }, payload: { type: 'object' } } } } } },
        responses: { 200: ok('Processed or duplicate'), 400: err('Invalid signature or payload'), 500: err('Processing failed — provider should retry') },
      },
    },
  },
};

export default swaggerSpec;
