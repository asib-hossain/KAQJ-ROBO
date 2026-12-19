import type { Locale } from "./config";

/**
 * Single source of truth for UI copy.
 * `bn` defines the shape; `en` is type-enforced to match it exactly.
 * Keep copy minimal by design (Owner direction: avoid excessive text).
 */
const bn = {
  meta: {
    title: "KAQJ ROBO",
    description:
      "KAQJ ROBO — কমপ্যাক্ট রোবট ডিজাইন ও তৈরির প্রতিষ্ঠান। প্রথম দুটি রোবট: QUBI ও ERA।",
  },
  nav: {
    robots: "রোবট",
    technology: "প্রযুক্তি",
    about: "আমাদের সম্পর্কে",
    contact: "যোগাযোগ",
  },
  hero: {
    title: "নিখুঁত রোবটিক্স।",
    subtitle: "আমরা ছোট, স্মার্ট রোবট বানাই — শুরু হলো QUBI ও ERA দিয়ে।",
    ctaPrimary: "QUBI ও ERA দেখুন",
    ctaSecondary: "যোগাযোগ করুন",
  },
  pages: {
    robots: {
      title: "রোবটসমূহ",
      body: "QUBI ও ERA — দুটি রোবটের পরিচিতি ও প্রি-অর্ডার তথ্য আসছে।",
    },
    technology: {
      title: "প্রযুক্তি",
      body: "KAQJ ROBO-র প্রযুক্তি ও Mini OS-এর বিবরণ আসছে।",
    },
    about: {
      title: "আমাদের সম্পর্কে",
      body: "KAQJ ROBO সম্পর্কে বিস্তারিত আসছে।",
    },
    contact: {
      title: "যোগাযোগ",
      body: "যেকোনো প্রশ্ন বা অর্ডারের জন্য সরাসরি ইমেইল করুন।",
    },
  },
  comingSoon: "এই পৃষ্ঠাটি পরের মাইলস্টোনে আসছে।",
  footer: {
    rights: "সর্বস্বত্ব সংরক্ষিত।",
  },
  a11y: {
    themeToggle: "থিম পরিবর্তন করুন",
    languageSwitch: "ভাষা পরিবর্তন করুন",
    openMenu: "মেনু খুলুন",
    closeMenu: "মেনু বন্ধ করুন",
  },
  notFound: {
    title: "পৃষ্ঠা পাওয়া যায়নি",
    body: "আপনি যে পৃষ্ঠাটি খুঁজছেন সেটি নেই।",
    back: "হোমে ফিরে যান",
  },
};

export type Dictionary = typeof bn;

const en: Dictionary = {
  meta: {
    title: "KAQJ ROBO",
    description:
      "KAQJ ROBO — designing and building compact robots. Our first two robots: QUBI and ERA.",
  },
  nav: {
    robots: "Robots",
    technology: "Technology",
    about: "About",
    contact: "Contact",
  },
  hero: {
    title: "Precision robotics.",
    subtitle: "We build small, smart robots — starting with QUBI and ERA.",
    ctaPrimary: "Meet QUBI & ERA",
    ctaSecondary: "Contact us",
  },
  pages: {
    robots: {
      title: "Robots",
      body: "Introducing QUBI and ERA — details and pre-order information are coming.",
    },
    technology: {
      title: "Technology",
      body: "Details about KAQJ ROBO technology and the Mini OS are coming.",
    },
    about: {
      title: "About",
      body: "More about KAQJ ROBO is coming.",
    },
    contact: {
      title: "Contact",
      body: "For any question or order, reach us directly by email.",
    },
  },
  comingSoon: "This page is coming in an upcoming milestone.",
  footer: {
    rights: "All rights reserved.",
  },
  a11y: {
    themeToggle: "Toggle theme",
    languageSwitch: "Switch language",
    openMenu: "Open menu",
    closeMenu: "Close menu",
  },
  notFound: {
    title: "Page not found",
    body: "The page you are looking for does not exist.",
    back: "Back to home",
  },
};

export const dictionaries: Record<Locale, Dictionary> = { bn, en };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
