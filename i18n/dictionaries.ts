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
  /* W2 homepage copy. Keep minimal by design: Show more. Say less. */
  home: {
    showcase: {
      label: "রোবটসমূহ",
      lines: {
        qubi: "আমাদের প্রথম রোবট।",
        era: "আমাদের দ্বিতীয় রোবট।",
      },
      priceAsk: "দাম জানতে যোগাযোগ করুন",
      preorder: "প্রি-অর্ডার",
      conceptNote: "কনসেপ্ট রেন্ডার · চূড়ান্ত ডিজাইন নয়",
      altQubi: "KAQJ QUBI রোবটের কনসেপ্ট রেন্ডার",
      altEra: "KAQJ ERA রোবটের কনসেপ্ট রেন্ডার",
    },
    preorder: {
      title: "প্রি-অর্ডার আগ্রহ",
      formName: "নাম",
      formEmail: "ইমেইল",
      formMessage: "বার্তা (ঐচ্ছিক)",
      submit: "ইমেইলে পাঠান",
      disclosure:
        "এটি সাময়িক ব্যবস্থা: পাঠালে আপনার ইমেইল অ্যাপ আগেই লেখা বার্তা নিয়ে খুলবে। এই ওয়েবসাইটে কিছু সংরক্ষিত হয় না এবং এখনো কোনো অনলাইন অর্ডার গ্রহণ করা হয় না।",
      opened:
        "আপনার ইমেইল অ্যাপ খুলতে বলা হয়েছে। খুললে না, তাহলে সরাসরি লিখুন:",
      close: "বন্ধ করুন",
    },
    contact: {
      label: "যোগাযোগ",
      line: "যেকোনো প্রশ্ন বা প্রি-অর্ডারের জন্য সরাসরি ইমেইল করুন।",
    },
  },
  pages: {
    robots: {
      title: "রোবটসমূহ",
      body: "QUBI ও ERA — আমাদের প্রথম দুটি রোবট।",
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
  /* W2 homepage copy. Keep minimal by design: Show more. Say less. */
  home: {
    showcase: {
      label: "Robots",
      lines: {
        qubi: "Our first robot.",
        era: "Our second robot.",
      },
      priceAsk: "Contact us for pricing",
      preorder: "Pre-order",
      conceptNote: "Concept render · not the final design",
      altQubi: "Concept render of the KAQJ QUBI robot",
      altEra: "Concept render of the KAQJ ERA robot",
    },
    preorder: {
      title: "Pre-order interest",
      formName: "Name",
      formEmail: "Email",
      formMessage: "Message (optional)",
      submit: "Send via email",
      disclosure:
        "This is a temporary flow: submitting opens your email app with a prefilled message. Nothing is stored on this website and no online orders are taken yet.",
      opened: "Your email app should have opened. If it did not, write to us directly:",
      close: "Close",
    },
    contact: {
      label: "Contact",
      line: "For any question or pre-order, email us directly.",
    },
  },
  pages: {
    robots: {
      title: "Robots",
      body: "QUBI and ERA — our first two robots.",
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
