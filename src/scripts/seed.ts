import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { Category } from "../models/category.model.js";
import { Listing, type ListingCondition } from "../models/listing.model.js";
import { Order } from "../models/order.model.js";
import { Review } from "../models/review.model.js";
import { User } from "../models/user.model.js";

const SEED_CATEGORIES = [
  {
    name: "Electronics",
    description: "Phones, laptops, cameras, audio gear and accessories",
    image:
      "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=900&q=80",
    isActive: true,
  },
  {
    name: "Furniture",
    description: "Sofas, desks, chairs, shelves and home decor",
    image:
      "https://images.unsplash.com/photo-1538688525198-9b88f6f53126?auto=format&fit=crop&w=900&q=80",
    isActive: true,
  },
  {
    name: "Vehicles",
    description: "Bicycles, motorbikes, scooters and riding gear",
    image:
      "https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=900&q=80",
    isActive: true,
  },
  {
    name: "Books",
    description: "Academic textbooks, fiction, tech and rare editions",
    image:
      "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=900&q=80",
    isActive: true,
  },
  {
    name: "Fashion",
    description: "Watches, bags, sneakers, jackets and accessories",
    image:
      "https://images.unsplash.com/photo-1445205170230-053b83016050?auto=format&fit=crop&w=900&q=80",
    isActive: true,
  },
  {
    name: "Home Appliances",
    description: "Kitchen gadgets, cooling, coffee makers and essentials",
    image:
      "https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=900&q=80",
    isActive: true,
  },
];

const SEED_SELLERS = [
  {
    email: "seller.nafis@bechedaw.com",
    name: "Nafis Rahman",
    role: "seller" as const,
    sellerStatus: "approved" as const,
    businessName: "Dhaka Tech & Living",
    businessDescription:
      "Verified reseller of pre-owned laptops, cameras, and modern home furniture in Dhaka.",
    address: "Dhanmondi, Dhaka",
    phone: "+8801711000101",
    profileImage: null,
  },
  {
    email: "seller.tasnim@bechedaw.com",
    name: "Tasnim Akter",
    role: "seller" as const,
    sellerStatus: "approved" as const,
    businessName: "Port City Finds",
    businessDescription:
      "Curated Apple devices, audio gear, and everyday home appliances in Chattogram.",
    address: "GEC Circle, Chattogram",
    phone: "+8801711000102",
    profileImage: null,
  },
  {
    email: "seller.samiul@bechedaw.com",
    name: "Samiul Haque",
    role: "seller" as const,
    sellerStatus: "approved" as const,
    businessName: "Trail & Gear BD",
    businessDescription:
      "Serviced mountain bikes, commuter bicycles, and outdoor riding accessories.",
    address: "Uttara Sector 7, Dhaka",
    phone: "+8801711000103",
    profileImage: null,
  },
  {
    email: "seller.raisa@bechedaw.com",
    name: "Raisa Islam",
    role: "seller" as const,
    sellerStatus: "approved" as const,
    businessName: "Sylhet Vintage & Style",
    businessDescription:
      "Pre-loved watches, bags, sneakers, and handpicked book collections from Sylhet.",
    address: "Zindabazar, Sylhet",
    phone: "+8801711000104",
    profileImage: null,
  },
];

const SEED_BUYERS = [
  {
    email: "buyer.arif@bechedaw.com",
    name: "Arifuzzaman Khan",
    role: "user" as const,
    address: "Dhanmondi, Dhaka",
    phone: "+8801811000201",
  },
  {
    email: "buyer.nusrat@bechedaw.com",
    name: "Nusrat Jahan",
    role: "user" as const,
    address: "Agrabad, Chattogram",
    phone: "+8801811000202",
  },
  {
    email: "buyer.tanvir@bechedaw.com",
    name: "Tanvir Ahmed",
    role: "user" as const,
    address: "Amberkhana, Sylhet",
    phone: "+8801811000203",
  },
];

interface SeedListingDef {
  title: string;
  description: string;
  images: string[];
  price: number;
  category: string;
  condition: ListingCondition;
  location: string;
  sellerEmail: string;
  isFeatured: boolean;
  views: number;
}

const SEED_LISTINGS: SeedListingDef[] = [
  {
    title: "Mid-Century 3-Seater Velvet Sofa",
    description:
      "Clean emerald-toned frame with solid teak legs, lightly used in a smoke-free apartment for 8 months.",
    images: [
      "https://images.unsplash.com/photo-1555041469-a586c61ea9bc?auto=format&fit=crop&w=900&q=80",
    ],
    price: 18500,
    category: "Furniture",
    condition: "like-new",
    location: "Dhanmondi, Dhaka",
    sellerEmail: "seller.nafis@bechedaw.com",
    isFeatured: true,
    views: 248,
  },
  {
    title: "Fujifilm X-T30 II Mirrorless Camera",
    description:
      "Includes 18-55mm kit lens, two original batteries, leather strap, and full retail box with invoice.",
    images: [
      "https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?auto=format&fit=crop&w=900&q=80",
    ],
    price: 68000,
    category: "Electronics",
    condition: "used",
    location: "Banani, Dhaka",
    sellerEmail: "seller.nafis@bechedaw.com",
    isFeatured: true,
    views: 412,
  },
  {
    title: "MacBook Air M2 (8GB / 256GB)",
    description:
      "Battery health 96%, zero scratches on screen or chassis. Original MagSafe charger and sleeve included.",
    images: [
      "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?auto=format&fit=crop&w=900&q=80",
    ],
    price: 89000,
    category: "Electronics",
    condition: "like-new",
    location: "GEC Circle, Chattogram",
    sellerEmail: "seller.tasnim@bechedaw.com",
    isFeatured: true,
    views: 530,
  },
  {
    title: "Trek Marlin 5 Mountain Bicycle",
    description:
      "Aluminum frame size M, hydraulic disc brakes, recently serviced gears and fresh knobby tires.",
    images: [
      "https://images.unsplash.com/photo-1485965120184-e220f721d03e?auto=format&fit=crop&w=900&q=80",
    ],
    price: 34500,
    category: "Vehicles",
    condition: "used",
    location: "Uttara Sector 7, Dhaka",
    sellerEmail: "seller.samiul@bechedaw.com",
    isFeatured: true,
    views: 194,
  },
  {
    title: "Sony WH-1000XM5 Noise Cancelling",
    description:
      "Refurbished with brand-new ear cushions, crisp sound, carrying case, and USB-C charging cable.",
    images: [
      "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80",
    ],
    price: 21500,
    category: "Electronics",
    condition: "refurbished",
    location: "Zindabazar, Sylhet",
    sellerEmail: "seller.raisa@bechedaw.com",
    isFeatured: true,
    views: 306,
  },
  {
    title: "Minimalist Leather Strap Watch",
    description:
      "Unworn gift piece with sapphire glass, stainless steel case, original cushion box, and warranty card.",
    images: [
      "https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80",
    ],
    price: 6200,
    category: "Fashion",
    condition: "new",
    location: "Mirpur DOHS, Dhaka",
    sellerEmail: "seller.raisa@bechedaw.com",
    isFeatured: true,
    views: 175,
  },
  {
    title: "iPhone 13 (128GB, Midnight)",
    description:
      "Battery health 88%, Face ID and True Tone working properly. Includes original cable and silicone case.",
    images: [
      "https://images.unsplash.com/photo-1591337676887-a217a6970a8a?auto=format&fit=crop&w=900&q=80",
    ],
    price: 49500,
    category: "Electronics",
    condition: "used",
    location: "Dhanmondi, Dhaka",
    sellerEmail: "seller.nafis@bechedaw.com",
    isFeatured: true,
    views: 642,
  },
  {
    title: "Ergonomic Mesh Office Chair",
    description:
      "Adjustable lumbar support, breathable mesh backrest, smooth 360-degree casters. Great for WFH setups.",
    images: [
      "https://images.unsplash.com/photo-1580480055273-228ff5388ef8?auto=format&fit=crop&w=900&q=80",
    ],
    price: 9500,
    category: "Furniture",
    condition: "like-new",
    location: "Agrabad, Chattogram",
    sellerEmail: "seller.tasnim@bechedaw.com",
    isFeatured: true,
    views: 215,
  },
  {
    title: "Canon EOS M50 Content Creator Kit",
    description:
      "Flip screen, 4K video ready, crisp autofocus. Ideal for YouTube, vlogging, and product photography.",
    images: [
      "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=900&q=80",
    ],
    price: 44000,
    category: "Electronics",
    condition: "used",
    location: "Rajshahi Sadar, Rajshahi",
    sellerEmail: "seller.nafis@bechedaw.com",
    isFeatured: false,
    views: 158,
  },
  {
    title: "Solid Oak Study Desk (4ft)",
    description:
      "Sturdy handcrafted wooden desk with two deep drawers and cable grommet. Minimal surface wear.",
    images: [
      "https://images.unsplash.com/photo-1518455027359-f3f8164ba6bd?auto=format&fit=crop&w=900&q=80",
    ],
    price: 12000,
    category: "Furniture",
    condition: "used",
    location: "Gulshan 1, Dhaka",
    sellerEmail: "seller.nafis@bechedaw.com",
    isFeatured: false,
    views: 132,
  },
  {
    title: "Classic Road Commuter Bicycle",
    description:
      "Lightweight steel frame, 7-speed Shimano shifter, rear luggage rack and front LED headlight fitted.",
    images: [
      "https://images.unsplash.com/photo-1532298229144-0ec0c57515c7?auto=format&fit=crop&w=900&q=80",
    ],
    price: 16500,
    category: "Vehicles",
    condition: "like-new",
    location: "Khulna Sadar, Khulna",
    sellerEmail: "seller.samiul@bechedaw.com",
    isFeatured: false,
    views: 121,
  },
  {
    title: "Full-Face Matte Motorcycle Helmet",
    description:
      "DOT-certified shell, anti-fog clear visor, removable washable inner liner. Worn only a handful of times.",
    images: [
      "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=900&q=80",
    ],
    price: 4800,
    category: "Vehicles",
    condition: "like-new",
    location: "Uttara Sector 11, Dhaka",
    sellerEmail: "seller.samiul@bechedaw.com",
    isFeatured: false,
    views: 97,
  },
  {
    title: "Software Engineering Classic Book Bundle",
    description:
      "Clean paperback set covering algorithms, system design, and JavaScript architecture. No pen markings.",
    images: [
      "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=900&q=80",
    ],
    price: 2200,
    category: "Books",
    condition: "like-new",
    location: "Nilkhet, Dhaka",
    sellerEmail: "seller.raisa@bechedaw.com",
    isFeatured: false,
    views: 284,
  },
  {
    title: "Hardcover Fiction Novel Collection (6 Books)",
    description:
      "Well-preserved international bestsellers from a personal home library, dust jackets intact.",
    images: [
      "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=900&q=80",
    ],
    price: 1650,
    category: "Books",
    condition: "used",
    location: "Amberkhana, Sylhet",
    sellerEmail: "seller.raisa@bechedaw.com",
    isFeatured: false,
    views: 112,
  },
  {
    title: "Nike Air Running Sneakers (EU 42)",
    description:
      "Genuine box-fresh pair received as an incorrect size. Cushioned midsole and breathable knit upper.",
    images: [
      "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80",
    ],
    price: 7800,
    category: "Fashion",
    condition: "new",
    location: "Bashundhara R/A, Dhaka",
    sellerEmail: "seller.raisa@bechedaw.com",
    isFeatured: false,
    views: 263,
  },
  {
    title: "Compact Stainless Espresso Maker",
    description:
      "15-bar pump espresso machine with milk frother wand. Descaled and tested before listing.",
    images: [
      "https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?auto=format&fit=crop&w=900&q=80",
    ],
    price: 14500,
    category: "Home Appliances",
    condition: "refurbished",
    location: "Nasirabad, Chattogram",
    sellerEmail: "seller.tasnim@bechedaw.com",
    isFeatured: false,
    views: 189,
  },
  {
    title: "Digital Air Fryer (4.5L Capacity)",
    description:
      "Touch preset panel, non-stick dishwasher-safe basket, lightly used for 3 months before relocation.",
    images: [
      "https://images.unsplash.com/photo-1585515320310-259814833e62?auto=format&fit=crop&w=900&q=80",
    ],
    price: 6900,
    category: "Home Appliances",
    condition: "like-new",
    location: "Mohammadpur, Dhaka",
    sellerEmail: "seller.tasnim@bechedaw.com",
    isFeatured: false,
    views: 144,
  },
  {
    title: "Scandinavian Table Lamp with Linen Shade",
    description:
      "Warm ambient lighting with solid ash wood tripod base and braided fabric power cord.",
    images: [
      "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80",
    ],
    price: 2900,
    category: "Furniture",
    condition: "new",
    location: "Zindabazar, Sylhet",
    sellerEmail: "seller.raisa@bechedaw.com",
    isFeatured: false,
    views: 88,
  },
];

const SEED_REVIEWS = [
  {
    buyerEmail: "buyer.arif@bechedaw.com",
    listingTitle: "MacBook Air M2 (8GB / 256GB)",
    rating: 5,
    comment:
      "Bought a MacBook Air from a verified seller in Chattogram. Online payment verification gave me complete peace of mind — it arrived exactly as pictured.",
  },
  {
    buyerEmail: "buyer.nusrat@bechedaw.com",
    listingTitle: "Mid-Century 3-Seater Velvet Sofa",
    rating: 5,
    comment:
      "Selling and buying furniture used to mean endless spam messages. On Bechedaw everything was approved quickly and matched the listing photos.",
  },
  {
    buyerEmail: "buyer.tanvir@bechedaw.com",
    listingTitle: "Fujifilm X-T30 II Mirrorless Camera",
    rating: 5,
    comment:
      "Transparent condition details, verified seller badge, and smooth delivery to Sylhet. Best pre-owned marketplace experience I have tried.",
  },
];

async function runSeed() {
  await connectDB();

  // 1. Seed categories idempotently
  const categoryMap = new Map<string, mongoose.Types.ObjectId>();
  for (const cat of SEED_CATEGORIES) {
    const doc = await Category.findOneAndUpdate(
      { name: cat.name },
      { $set: cat },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    categoryMap.set(cat.name, doc._id);
  }
  console.log(`[seed] Categories ready: ${categoryMap.size}`);

  // 2. Seed demo sellers & buyers idempotently
  const userMap = new Map<string, mongoose.Types.ObjectId>();
  for (const seller of SEED_SELLERS) {
    const doc = await User.findOneAndUpdate(
      { email: seller.email },
      {
        $setOnInsert: {
          ...seller,
          emailVerified: true,
          isBanned: false,
          wishlist: [],
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    userMap.set(seller.email, doc._id);
  }
  for (const buyer of SEED_BUYERS) {
    const doc = await User.findOneAndUpdate(
      { email: buyer.email },
      {
        $setOnInsert: {
          ...buyer,
          emailVerified: true,
          sellerStatus: null,
          isBanned: false,
          wishlist: [],
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    userMap.set(buyer.email, doc._id);
  }
  console.log(`[seed] Demo users ready: ${userMap.size}`);

  // 3. Seed 18 listings idempotently (keyed by title + sellerId)
  const listingMap = new Map<
    string,
    { _id: mongoose.Types.ObjectId; sellerId: mongoose.Types.ObjectId; price: number; image: string; condition: ListingCondition; location: string }
  >();
  for (const item of SEED_LISTINGS) {
    const categoryId = categoryMap.get(item.category);
    const sellerId = userMap.get(item.sellerEmail);
    if (!categoryId || !sellerId) {
      throw new Error(`Missing category or seller for listing: ${item.title}`);
    }

    const doc = await Listing.findOneAndUpdate(
      { title: item.title, sellerId },
      {
        $setOnInsert: {
          title: item.title,
          description: item.description,
          images: item.images,
          price: item.price,
          categoryId,
          condition: item.condition,
          location: item.location,
          sellerId,
          status: "approved",
          isFeatured: item.isFeatured,
          views: item.views,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );

    listingMap.set(item.title, {
      _id: doc._id,
      sellerId,
      price: item.price,
      image: item.images[0],
      condition: item.condition,
      location: item.location,
    });
  }
  console.log(`[seed] Listings ready: ${listingMap.size}`);

  // 4. Seed 3 delivered orders + 3 reviews idempotently for homepage Testimonials
  let reviewCount = 0;
  for (const rev of SEED_REVIEWS) {
    const buyerId = userMap.get(rev.buyerEmail);
    const listingRef = listingMap.get(rev.listingTitle);
    if (!buyerId || !listingRef) continue;

    const buyerDoc = await User.findById(buyerId).lean();
    const order = await Order.findOneAndUpdate(
      { buyerId, listingId: listingRef._id },
      {
        $setOnInsert: {
          buyerId,
          sellerId: listingRef.sellerId,
          listingId: listingRef._id,
          listingSnapshot: {
            title: rev.listingTitle,
            image: listingRef.image,
            price: listingRef.price,
            condition: listingRef.condition,
            location: listingRef.location,
          },
          amount: listingRef.price,
          status: "delivered",
          paymentStatus: "paid",
          shippingAddress: {
            fullName: buyerDoc?.name || "Verified Buyer",
            phone: buyerDoc?.phone || "+8801700000000",
            street: "Sample Delivery Address",
            city: buyerDoc?.address || "Dhaka",
          },
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );

    await Review.findOneAndUpdate(
      { orderId: order._id },
      {
        $setOnInsert: {
          orderId: order._id,
          reviewerId: buyerId,
          sellerId: listingRef.sellerId,
          listingId: listingRef._id,
          rating: rev.rating,
          comment: rev.comment,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    reviewCount += 1;
  }
  console.log(`[seed] Reviews ready: ${reviewCount}`);

  await mongoose.disconnect();
  process.exit(0);
}

runSeed().catch((err) => {
  console.error("[seed] Failed:", err);
  process.exit(1);
});
