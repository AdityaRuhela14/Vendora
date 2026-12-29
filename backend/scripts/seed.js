/**
 * Seeds a local development / demo marketplace.
 * Idempotent: records are upserted by natural keys (email, slug, SKU code).
 *
 * Usage: npm run seed            (from repo root or backend/)
 *
 * Demo credentials (development only — change before any shared deployment):
 *   admin@vendora.test    / Admin@12345
 *   customer@vendora.test / Customer@12345
 *   aranya@vendora.test   / Vendor@12345   (approved vendor)
 *   lumen@vendora.test    / Vendor@12345
 *   terra@vendora.test    / Vendor@12345
 *   bloom@vendora.test    / Vendor@12345
 *   pending@vendora.test  / Vendor@12345   (pending application)
 */
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { closeRedis } from '../src/config/redis.js';
import { closeQueues } from '../src/jobs/queues.js';
import User from '../src/models/User.js';
import Vendor from '../src/models/Vendor.js';
import Category from '../src/models/Category.js';
import Product from '../src/models/Product.js';
import SKU from '../src/models/SKU.js';
import Address from '../src/models/Address.js';
import Coupon from '../src/models/Coupon.js';
import { slugify } from '../src/utils/slugify.js';
import { updateSettings, getSettings } from '../src/services/settingsService.js';
import { recomputeProductStats } from '../src/services/productService.js';

const img = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1000&q=80`;

const CATEGORIES = [
  { name: 'Fashion', slug: 'fashion', description: 'Considered clothing and handcrafted textiles.', imageUrl: img('photo-1521572163474-6864f9cf17ab'), sortOrder: 1 },
  { name: 'Electronics', slug: 'electronics', description: 'Audio, wearables and everyday technology.', imageUrl: img('photo-1505740420928-5e560c06d30e'), sortOrder: 2 },
  { name: 'Home & Living', slug: 'home-living', description: 'Furniture, lighting and objects for slow living.', imageUrl: img('photo-1616486338812-3dadae4b4ace'), sortOrder: 3 },
  { name: 'Beauty', slug: 'beauty', description: 'Botanical skincare and clean fragrances.', imageUrl: img('photo-1571781926291-c477ebfd024b'), sortOrder: 4 },
  { name: 'Accessories', slug: 'accessories', description: 'Bags, watches and finishing touches.', imageUrl: img('photo-1553062407-98eeb64c6a62'), sortOrder: 5 },
  { name: 'Footwear', slug: 'footwear', description: 'Everyday sneakers and handcrafted shoes.', imageUrl: img('photo-1549298916-b41d501d3772'), sortOrder: 6 },
  { name: 'Kitchen & Dining', slug: 'kitchen-dining', description: 'Cookware and tableware made to last.', imageUrl: img('photo-1556909114-f6e7ad7d3136'), sortOrder: 7 },
  { name: 'Stationery', slug: 'stationery', description: 'Notebooks, planners and desk essentials.', imageUrl: img('photo-1497215728101-856f4ea42174'), sortOrder: 8 },
];

const VENDORS = [
  {
    email: 'aranya@vendora.test',
    ownerName: 'Aranya Mehta',
    businessName: 'Aranya Studio',
    slug: 'aranya-studio',
    description:
      'A slow-fashion studio from Jaipur working with handloom cotton, natural dyes and small-batch tailoring. Every piece is cut and finished by our in-house team.',
    phone: '+91 98200 11001',
    address: { line1: '14 Gulmohar Lane, Civil Lines', line2: '', city: 'Jaipur', state: 'Rajasthan', postalCode: '302006', country: 'India' },
    gstin: '08ABCDE1234F1Z5',
    commissionRate: 12,
    categories: ['fashion', 'accessories'],
  },
  {
    email: 'lumen@vendora.test',
    ownerName: 'Kabir Rao',
    businessName: 'Lumen & Co.',
    slug: 'lumen-and-co',
    description:
      'Independent audio and wearable tech curated for people who care about how things sound and feel. Two-year warranty on every product, handled in-house.',
    phone: '+91 98200 11002',
    address: { line1: '2nd Floor, 88 Residency Road', line2: 'Ashok Nagar', city: 'Bengaluru', state: 'Karnataka', postalCode: '560025', country: 'India' },
    gstin: '29ABCDE1234F1Z5',
    commissionRate: 8,
    categories: ['electronics', 'accessories'],
  },
  {
    email: 'terra@vendora.test',
    ownerName: 'Meera Iyer',
    businessName: 'Terra Home',
    slug: 'terra-home',
    description:
      'Thoughtful objects for the home, made with solid wood, stoneware and natural fibres. We work with artisan clusters across Tamil Nadu and Kerala.',
    phone: '+91 98200 11003',
    address: { line1: '7 Boat House Road', line2: '', city: 'Kochi', state: 'Kerala', postalCode: '682001', country: 'India' },
    gstin: '32ABCDE1234F1Z5',
    commissionRate: 10,
    categories: ['home-living', 'kitchen-dining', 'stationery'],
  },
  {
    email: 'bloom@vendora.test',
    ownerName: 'Ananya Bose',
    businessName: 'Bloom Botanicals',
    slug: 'bloom-botanicals',
    description:
      'Clean, cruelty-free skincare formulated with cold-pressed botanicals. Dermatologist tested, made in small batches in Kolkata.',
    phone: '+91 98200 11004',
    address: { line1: '23 Lake View Terrace', line2: '', city: 'Kolkata', state: 'West Bengal', postalCode: '700029', country: 'India' },
    gstin: '19ABCDE1234F1Z5',
    commissionRate: 15,
    categories: ['beauty', 'home-living'],
  },
];

// Prices are in integer paise. compareAtPrice = 0 when there is no strike-through price.
const PRODUCTS = [
  {
    vendor: 'aranya-studio',
    category: 'fashion',
    name: 'Handloom Cotton Kurta',
    brand: 'Aranya Studio',
    description:
      'A breathable straight-cut kurta woven on traditional pit looms in Rajasthan. Naturally dyed with indigo and madder, with a mandarin collar, coconut-shell buttons and side slits for easy movement.',
    tags: ['kurta', 'handloom', 'cotton', 'ethnic'],
    images: [img('photo-1583391733956-3750e0ff4e8b'), img('photo-1610030469983-98e550d6193c')],
    skus: [
      { code: 'ARN-KURTA-IND-S', title: 'Indigo / S', attributes: { Colour: 'Indigo', Size: 'S' }, price: 289000, compareAtPrice: 349000, stock: 24, lowStockThreshold: 5 },
      { code: 'ARN-KURTA-IND-M', title: 'Indigo / M', attributes: { Colour: 'Indigo', Size: 'M' }, price: 289000, compareAtPrice: 349000, stock: 30, lowStockThreshold: 5 },
      { code: 'ARN-KURTA-IND-L', title: 'Indigo / L', attributes: { Colour: 'Indigo', Size: 'L' }, price: 289000, compareAtPrice: 349000, stock: 18, lowStockThreshold: 5 },
    ],
  },
  {
    vendor: 'aranya-studio',
    category: 'fashion',
    name: 'Organic Linen Shirt',
    brand: 'Aranya Studio',
    description:
      'Relaxed-fit shirt in garment-washed European flax linen that softens with every wear. Features a camp collar, corozo buttons and a curved hem. Dyed in small batches with OEKO-TEX certified colours.',
    tags: ['shirt', 'linen', 'summer'],
    images: [img('photo-1596755094514-f87e34085b2c'), img('photo-1602810318383-e386cc2a3ccf')],
    skus: [
      { code: 'ARN-LINEN-SAGE-M', title: 'Sage / M', attributes: { Colour: 'Sage', Size: 'M' }, price: 349000, compareAtPrice: 0, stock: 20, lowStockThreshold: 4 },
      { code: 'ARN-LINEN-SAGE-L', title: 'Sage / L', attributes: { Colour: 'Sage', Size: 'L' }, price: 349000, compareAtPrice: 0, stock: 16, lowStockThreshold: 4 },
      { code: 'ARN-LINEN-SAND-XL', title: 'Sand / XL', attributes: { Colour: 'Sand', Size: 'XL' }, price: 349000, compareAtPrice: 0, stock: 3, lowStockThreshold: 4 },
    ],
  },
  {
    vendor: 'aranya-studio',
    category: 'accessories',
    name: 'Hand-Block Canvas Tote',
    brand: 'Aranya Studio',
    description:
      'A roomy everyday tote in 12 oz cotton canvas, hand block-printed with a floral jaal motif. Reinforced base, inner zip pocket and vegetable-tanned leather handles.',
    tags: ['tote', 'bag', 'canvas', 'handblock'],
    images: [img('photo-1544816155-12df9643f363'), img('photo-1590874103328-eac38a683ce7')],
    skus: [
      { code: 'ARN-TOTE-NAT', title: 'Natural / One Size', attributes: { Colour: 'Natural' }, price: 179000, compareAtPrice: 219000, stock: 40, lowStockThreshold: 6 },
    ],
  },
  {
    vendor: 'lumen-and-co',
    category: 'electronics',
    name: 'Aurelia Wireless Headphones',
    brand: 'Lumen Audio',
    description:
      'Over-ear wireless headphones with 40 mm bio-cellulose drivers, adaptive noise cancellation and 48-hour battery life. Memory-foam earcups wrapped in protein leather; folds flat into the included linen case.',
    tags: ['headphones', 'audio', 'wireless', 'anc'],
    images: [img('photo-1505740420928-5e560c06d30e'), img('photo-1583394838336-acd977736f90')],
    skus: [
      { code: 'LUM-AUR-BLK', title: 'Matte Black', attributes: { Colour: 'Matte Black' }, price: 1299000, compareAtPrice: 1599000, stock: 15, lowStockThreshold: 4 },
      { code: 'LUM-AUR-SND', title: 'Sandstone', attributes: { Colour: 'Sandstone' }, price: 1299000, compareAtPrice: 1599000, stock: 9, lowStockThreshold: 4 },
    ],
  },
  {
    vendor: 'lumen-and-co',
    category: 'electronics',
    name: 'Pulse Smartwatch Series 4',
    brand: 'Lumen Wear',
    description:
      'A slim aluminium smartwatch with an always-on AMOLED display, 24/7 heart-rate and SpO2 tracking, built-in GPS and 10-day battery life. 5 ATM water resistance and swappable silicone straps.',
    tags: ['smartwatch', 'wearable', 'fitness'],
    images: [img('photo-1523275335684-37898b6baf30'), img('photo-1546868871-7041f2a55e12')],
    skus: [
      { code: 'LUM-PULSE-41', title: '41 mm / Graphite', attributes: { Size: '41 mm', Colour: 'Graphite' }, price: 899000, compareAtPrice: 1099000, stock: 22, lowStockThreshold: 5 },
      { code: 'LUM-PULSE-45', title: '45 mm / Graphite', attributes: { Size: '45 mm', Colour: 'Graphite' }, price: 999000, compareAtPrice: 1199000, stock: 14, lowStockThreshold: 5 },
    ],
  },
  {
    vendor: 'lumen-and-co',
    category: 'electronics',
    name: 'Nomad Bluetooth Speaker',
    brand: 'Lumen Audio',
    description:
      'A pocketable speaker with a passive bass radiator, IP67 dust and water protection and 20 hours of playback. Pair two units for true stereo sound. USB-C charging and a braided lanyard included.',
    tags: ['speaker', 'bluetooth', 'portable'],
    images: [img('photo-1608043152269-423dbba4e7e1'), img('photo-1589003077984-894e133dabab')],
    skus: [
      { code: 'LUM-NOMAD-FOREST', title: 'Forest Green', attributes: { Colour: 'Forest Green' }, price: 449000, compareAtPrice: 549000, stock: 35, lowStockThreshold: 8 },
      { code: 'LUM-NOMAD-CLAY', title: 'Clay', attributes: { Colour: 'Clay' }, price: 449000, compareAtPrice: 549000, stock: 4, lowStockThreshold: 8 },
    ],
  },
  {
    vendor: 'lumen-and-co',
    category: 'accessories',
    name: 'Heritage Field Watch',
    brand: 'Lumen Wear',
    description:
      'A 38 mm automatic field watch with a brushed stainless-steel case, sapphire crystal and a 42-hour power reserve. Supplied with a quick-release vegetable-tanned leather strap.',
    tags: ['watch', 'automatic', 'accessories'],
    images: [img('photo-1524805444758-089113d48a6d'), img('photo-1547996160-81dfa63595aa')],
    skus: [
      { code: 'LUM-WATCH-CREAM', title: 'Cream Dial / Tan Strap', attributes: { Dial: 'Cream', Strap: 'Tan' }, price: 1899000, compareAtPrice: 2199000, stock: 7, lowStockThreshold: 3 },
    ],
  },
  {
    vendor: 'terra-home',
    category: 'home-living',
    name: 'Aranya Teak Lounge Chair',
    brand: 'Terra Home',
    description:
      'A mid-century inspired lounge chair in solid teak with a hand-woven cane back and a seat cushion in washable cotton-linen. Assembly is limited to attaching the legs with the included tool.',
    tags: ['chair', 'furniture', 'teak', 'living room'],
    images: [img('photo-1586023492125-27b2c045efd7'), img('photo-1567538096630-e0c55bd6374c')],
    skus: [
      { code: 'TER-CHAIR-TEAK', title: 'Teak / Natural Cane', attributes: { Finish: 'Teak', Weave: 'Natural Cane' }, price: 2499000, compareAtPrice: 2899000, stock: 6, lowStockThreshold: 2 },
    ],
  },
  {
    vendor: 'terra-home',
    category: 'home-living',
    name: 'Kumo Stoneware Vase',
    brand: 'Terra Home',
    description:
      'A sculptural stoneware vase thrown by hand in Auroville and finished in a speckled matte glaze. Watertight for fresh stems; each piece carries natural variation in tone and texture.',
    tags: ['vase', 'ceramic', 'decor'],
    images: [img('photo-1578500494198-246f612d3b3d'), img('photo-1581783898377-1c85bf937427')],
    skus: [
      { code: 'TER-VASE-SM', title: 'Small / 18 cm', attributes: { Size: '18 cm' }, price: 129000, compareAtPrice: 0, stock: 28, lowStockThreshold: 6 },
      { code: 'TER-VASE-LG', title: 'Large / 28 cm', attributes: { Size: '28 cm' }, price: 189000, compareAtPrice: 0, stock: 16, lowStockThreshold: 6 },
    ],
  },
  {
    vendor: 'terra-home',
    category: 'home-living',
    name: 'Linen Throw Blanket',
    brand: 'Terra Home',
    description:
      'A generously sized throw in stonewashed French flax linen, finished with hand-knotted fringing. Breathable in summer and cosy in winter; pre-washed for a lived-in softness from day one.',
    tags: ['throw', 'linen', 'blanket', 'bedding'],
    images: [img('photo-1580301762395-21ce84d00bc6'), img('photo-1522771739844-6a9f6d5f14af')],
    skus: [
      { code: 'TER-THROW-OAT', title: 'Oat / 180×240 cm', attributes: { Colour: 'Oat', Size: '180×240 cm' }, price: 399000, compareAtPrice: 479000, stock: 20, lowStockThreshold: 5 },
      { code: 'TER-THROW-FOREST', title: 'Forest / 180×240 cm', attributes: { Colour: 'Forest', Size: '180×240 cm' }, price: 399000, compareAtPrice: 479000, stock: 12, lowStockThreshold: 5 },
    ],
  },
  {
    vendor: 'terra-home',
    category: 'kitchen-dining',
    name: 'Studio Pour-Over Kettle',
    brand: 'Terra Home',
    description:
      'A 1-litre gooseneck kettle in brushed stainless steel with a precision spout, walnut handle and laser-etched temperature marks. Works on gas, induction and electric hobs.',
    tags: ['kettle', 'coffee', 'pour-over', 'kitchen'],
    images: [img('photo-1544787219-7f47ccb76574'), img('photo-1495474472287-4d71bcdd2085')],
    skus: [
      { code: 'TER-KETTLE-1L', title: 'Brushed Steel / 1 L', attributes: { Finish: 'Brushed Steel', Capacity: '1 L' }, price: 549000, compareAtPrice: 649000, stock: 18, lowStockThreshold: 4 },
    ],
  },
  {
    vendor: 'terra-home',
    category: 'kitchen-dining',
    name: 'Terracotta Dinner Set',
    brand: 'Terra Home',
    description:
      'A hand-finished dinner set for four in terracotta-clay stoneware: four dinner plates, four side plates and four bowls. Food-safe glaze, microwave and dishwasher safe.',
    tags: ['dinnerware', 'terracotta', 'plates', 'kitchen'],
    images: [img('photo-1578749556568-bc2c40e68b61'), img('photo-1603199506016-b9a594b593c0')],
    skus: [
      { code: 'TER-DINNER-4', title: 'Set of 12 / Terracotta', attributes: { Pieces: '12', Colour: 'Terracotta' }, price: 699000, compareAtPrice: 849000, stock: 10, lowStockThreshold: 3 },
    ],
  },
  {
    vendor: 'terra-home',
    category: 'stationery',
    name: 'Cotton Paper Journal',
    brand: 'Terra Home',
    description:
      'A lay-flat hardcover journal with 192 pages of 120 gsm cotton paper, fountain-pen friendly and acid-free. Hand-sewn binding with a ribbon marker and elastic closure.',
    tags: ['journal', 'notebook', 'planner', 'stationery'],
    images: [img('photo-1531346878377-a5be20888e57'), img('photo-1517842645767-c639042777db')],
    skus: [
      { code: 'TER-JOURNAL-A5', title: 'A5 / Forest Linen', attributes: { Size: 'A5', Cover: 'Forest Linen' }, price: 89000, compareAtPrice: 0, stock: 50, lowStockThreshold: 10 },
    ],
  },
  {
    vendor: 'bloom-botanicals',
    category: 'beauty',
    name: 'Marigold Renewal Face Oil',
    brand: 'Bloom Botanicals',
    description:
      'A lightweight nightly facial oil with cold-pressed marigold, rosehip and squalane that helps soften fine lines and restore the skin barrier. Non-comedogenic and free from synthetic fragrance.',
    tags: ['face oil', 'skincare', 'botanical', 'night'],
    images: [img('photo-1608248543803-ba4f8c70ae0b'), img('photo-1556228578-8c89e6adf883')],
    skus: [
      { code: 'BLO-FACE-30', title: '30 ml', attributes: { Volume: '30 ml' }, price: 149000, compareAtPrice: 179000, stock: 45, lowStockThreshold: 10 },
    ],
  },
  {
    vendor: 'bloom-botanicals',
    category: 'beauty',
    name: 'Himalayan Rose Body Butter',
    brand: 'Bloom Botanicals',
    description:
      'A whipped shea and cocoa butter balm scented with steam-distilled Himalayan rose. Rich enough for elbows and heels, yet it melts quickly without a greasy finish.',
    tags: ['body butter', 'rose', 'moisturiser'],
    images: [img('photo-1571781926291-c477ebfd024b'), img('photo-1601049541289-9b1b7bbbfe19')],
    skus: [
      { code: 'BLO-BUTTER-100', title: '100 g', attributes: { Weight: '100 g' }, price: 79000, compareAtPrice: 0, stock: 60, lowStockThreshold: 12 },
      { code: 'BLO-BUTTER-200', title: '200 g', attributes: { Weight: '200 g' }, price: 129000, compareAtPrice: 0, stock: 8, lowStockThreshold: 12 },
    ],
  },
  {
    vendor: 'bloom-botanicals',
    category: 'beauty',
    name: 'Vetiver & Cedar Eau de Parfum',
    brand: 'Bloom Botanicals',
    description:
      'An earthy, unisex fragrance built around Haitian vetiver, Atlas cedar and a whisper of pink pepper. 18% concentration in a recyclable glass flacon; lasts 6–8 hours on skin.',
    tags: ['perfume', 'fragrance', 'vetiver', 'unisex'],
    images: [img('photo-1541643600914-78b084683601'), img('photo-1594035910387-fea47794261f')],
    skus: [
      { code: 'BLO-VETIVER-50', title: '50 ml', attributes: { Volume: '50 ml' }, price: 259000, compareAtPrice: 299000, stock: 19, lowStockThreshold: 4 },
    ],
  },
  {
    vendor: 'bloom-botanicals',
    category: 'home-living',
    name: 'Soy Wax Amber Candle',
    brand: 'Bloom Botanicals',
    description:
      'Hand-poured soy wax candle in a reusable stoneware tumbler, with notes of amber, sandalwood and a hint of orange peel. Approximately 45 hours of burn time with a lead-free cotton wick.',
    tags: ['candle', 'home fragrance', 'soy'],
    images: [img('photo-1602874801006-e26c8f81b8b1'), img('photo-1603006905003-be475563bc59')],
    skus: [
      { code: 'BLO-CANDLE-200', title: '200 g / Amber', attributes: { Weight: '200 g', Scent: 'Amber' }, price: 119000, compareAtPrice: 0, stock: 32, lowStockThreshold: 8 },
    ],
  },
];

const TESTIMONIAL_FREE_NOTE = 'No orders or reviews are seeded — create them through the real checkout flow.';

async function upsertUser({ name, email, password, role }) {
  let user = await User.findOne({ email });
  if (!user) {
    user = new User({ name, email, passwordHash: password, role, status: 'active' });
    await user.save();
  } else {
    // Keep the demo password in sync so the documented credentials always work.
    user.name = name;
    user.role = role;
    user.status = 'active';
    user.passwordHash = password;
    await user.save();
  }
  return user;
}

async function main() {
  await connectDB();
  console.log(`Seeding Vendora into "${mongoose.connection.name}" ...`);

  await updateSettings({
    platformName: 'Vendora',
    supportEmail: 'support@vendora.test',
    announcement: 'Free delivery on orders above ₹999 · Handpicked independent labels',
    flatShippingFee: 4900,
    freeShippingThreshold: 99900,
    defaultCommissionRate: 10,
    defaultTaxRate: 18,
    reservationMinutes: 15,
    returnWindowDays: 7,
    maintenanceMode: false,
  });

  const admin = await upsertUser({ name: 'Vendora Admin', email: 'admin@vendora.test', password: 'Admin@12345', role: 'admin' });
  const customer = await upsertUser({ name: 'Riya Sharma', email: 'customer@vendora.test', password: 'Customer@12345', role: 'customer' });
  let customerAddress = await Address.findOne({ user: customer._id });
  if (!customerAddress) {
    customerAddress = await Address.create({
      user: customer._id,
      label: 'Home',
      fullName: 'Riya Sharma',
      phone: '+91 98765 43210',
      line1: '402, Palm Grove Apartments',
      line2: '12th Main, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      country: 'India',
      isDefault: true,
    });
  }

  const categoriesBySlug = new Map();
  for (const cat of CATEGORIES) {
    const doc = await Category.findOneAndUpdate(
      { slug: cat.slug },
      { $set: { ...cat, isActive: true, parent: null } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    categoriesBySlug.set(cat.slug, doc);
  }
  console.log(`  ${categoriesBySlug.size} categories ready`);

  const vendorsBySlug = new Map();
  for (const v of VENDORS) {
    const owner = await upsertUser({ name: v.ownerName, email: v.email, password: 'Vendor@12345', role: 'vendor' });
    const doc = await Vendor.findOneAndUpdate(
      { slug: v.slug },
      {
        $set: {
          user: owner._id,
          businessName: v.businessName,
          description: v.description,
          email: v.email,
          phone: v.phone,
          address: v.address,
          gstin: v.gstin,
          commissionRate: v.commissionRate,
          categories: v.categories.map((slug) => categoriesBySlug.get(slug)?._id).filter(Boolean),
          status: 'approved',
          approvedAt: new Date(),
          approvedBy: admin._id,
          rejectionReason: '',
          suspensionReason: '',
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    vendorsBySlug.set(v.slug, doc);
  }

  // A pending vendor application so administrators have something to review on a fresh install.
  const pendingOwner = await upsertUser({ name: 'Dev Malhotra', email: 'pending@vendora.test', password: 'Vendor@12345', role: 'customer' });
  if (!(await Vendor.exists({ user: pendingOwner._id }))) {
    await Vendor.create({
      user: pendingOwner._id,
      businessName: 'Dev’s Leather Works',
      slug: slugify('Devs Leather Works') + '-demo',
      description: 'Hand-stitched leather wallets, belts and card holders made in Kanpur. Applying to join Vendora as a demo application.',
      email: 'pending@vendora.test',
      phone: '+91 98200 11005',
      address: { line1: '9 Mall Road', line2: '', city: 'Kanpur', state: 'Uttar Pradesh', postalCode: '208001', country: 'India' },
      categories: [categoriesBySlug.get('accessories')?._id].filter(Boolean),
      status: 'pending',
    });
  }
  console.log(`  ${vendorsBySlug.size} approved vendors + 1 pending application ready`);

  let productCount = 0;
  let skuCount = 0;
  for (const p of PRODUCTS) {
    const vendor = vendorsBySlug.get(p.vendor);
    const category = categoriesBySlug.get(p.category);
    if (!vendor || !category) throw new Error(`Seed mapping error for product "${p.name}"`);
    const slug = slugify(p.name);
    const product = await Product.findOneAndUpdate(
      { slug },
      {
        $set: {
          vendor: vendor._id,
          category: category._id,
          name: p.name,
          description: p.description,
          brand: p.brand,
          tags: p.tags,
          images: p.images.map((url) => ({ url, publicId: '', alt: p.name })),
          status: 'published',
          moderationStatus: 'approved',
          moderationNote: '',
          moderatedBy: admin._id,
          moderatedAt: new Date(),
          publishedAt: new Date(),
        },
        $setOnInsert: { slug },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    for (const s of p.skus) {
      await SKU.findOneAndUpdate(
        { code: s.code },
        {
          $set: {
            product: product._id,
            vendor: vendor._id,
            title: s.title,
            attributes: s.attributes,
            price: s.price,
            compareAtPrice: s.compareAtPrice || 0,
            stock: s.stock,
            lowStockThreshold: s.lowStockThreshold ?? 5,
            isActive: true,
          },
          $setOnInsert: { code: s.code, reserved: 0 },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      );
      skuCount += 1;
    }
    await recomputeProductStats(product._id);
    productCount += 1;
  }
  console.log(`  ${productCount} products / ${skuCount} SKUs ready`);

  const inAYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  const coupons = [
    {
      code: 'WELCOME10',
      description: '10% off your first order (up to ₹200 off)',
      type: 'percent',
      value: 10,
      maxDiscount: 20000,
      minOrderAmount: 99900,
      scope: 'all',
      perUserLimit: 1,
      usageLimit: 5000,
      expiresAt: inAYear,
      createdBy: admin._id,
    },
    {
      code: 'FESTIVE500',
      description: 'Flat ₹500 off orders above ₹2,999',
      type: 'fixed',
      value: 50000,
      maxDiscount: null,
      minOrderAmount: 299900,
      scope: 'all',
      perUserLimit: 3,
      usageLimit: 1000,
      expiresAt: inAYear,
      createdBy: admin._id,
    },
    {
      code: 'LUMEN15',
      description: '15% off Lumen & Co. products (up to ₹1,500 off)',
      type: 'percent',
      value: 15,
      maxDiscount: 150000,
      minOrderAmount: 0,
      scope: 'vendor',
      vendorIds: [vendorsBySlug.get('lumen-and-co')._id],
      perUserLimit: 2,
      usageLimit: 300,
      expiresAt: inAYear,
      createdBy: admin._id,
    },
  ];
  for (const c of coupons) {
    await Coupon.updateOne({ code: c.code }, { $setOnInsert: c }, { upsert: true });
  }
  console.log('  coupons ready: WELCOME10, FESTIVE500, LUMEN15');

  const settings = await getSettings();
  console.log(`Done. Platform settings: commission ${settings.defaultCommissionRate}%, GST ${settings.defaultTaxRate}%, reservation ${settings.reservationMinutes} min.`);
  console.log('Demo accounts: admin@vendora.test / Admin@12345 · customer@vendora.test / Customer@12345 · aranya@vendora.test / Vendor@12345 (approved vendor) · pending@vendora.test / Vendor@12345 (pending application)');
  console.log(TESTIMONIAL_FREE_NOTE);
  void customerAddress;
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeQueues().catch(() => {});
    await closeRedis().catch(() => {});
    await disconnectDB().catch(() => {});
  });
