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
    login: "লগ ইন",
    register: "নিবন্ধন করুন",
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
  auth: {
    login: {
      title: "লগ ইন",
      subtitle: "আপনার KAQJ ROBO অ্যাকাউন্টে প্রবেশ করুন।",
      email: "ইমেইল",
      password: "পাসওয়ার্ড",
      submit: "লগ ইন",
      forgot: "পাসওয়ার্ড ভুলে গেছেন?",
      noAccount: "অ্যাকাউন্ট নেই?",
      registerLink: "নিবন্ধন করুন",
      google: "Google দিয়ে চালিয়ে যান",
    },
    register: {
      title: "অ্যাকাউন্ট তৈরি করুন",
      subtitle: "নিবন্ধনের পর ইমেইলে ৬ ডিজিটের যাচাই কোড পাঠানো হবে — কোডটি দিয়ে ইমেইল যাচাই করে ড্যাশবোর্ডে যান।",
      name: "পুরো নাম",
      email: "ইমেইল",
      phone: "ফোন নম্বর",
      phoneHint: "উদাহরণ: 01712345678 বা +8801712345678",
      password: "পাসওয়ার্ড",
      passwordHint: "কমপক্ষে ৮ অক্ষর, অক্ষর ও সংখ্যা মিলবে",
      confirmPassword: "পাসওয়ার্ড নিশ্চিত করুন",
      submit: "নিবন্ধন করুন",
      haveAccount: "অ্যাকাউন্ট আছে?",
      loginLink: "লগ ইন",
    },
    verifyCode: {
      title: "ইমেইল যাচাই করুন",
      subtitle: "ইমেইলে পাঠানো ৬ ডিজিটের কোডটি লিখুন।",
      email: "ইমেইল",
      code: "যাচাই কোড",
      codeHint: "ইমেইলে পাঠানো ৬ ডিজিটের কোড",
      submit: "কোড যাচাই করুন",
      resend: "ইমেইল আবার পাঠান",
      resendIn: "আবার পাঠানো যাবে {seconds} সেকেন্ড পরে",
      resendSent: "নতুন কোড পাঠানো হয়েছে — আগের কোড বাতিল হয়েছে, ইনবক্স দেখুন।",
      unverifiedNotice: "আপনার ইমেইল এখনো যাচাই করা হয়নি। আপনার ইমেইলে নতুন একটি ৬ সংখ্যার কোড পাঠানো হয়েছে।",
      success: "ইমেইল যাচাই সম্পন্ন হয়েছে!",
      successBody: "আপনার অ্যাকাউন্ট সক্রিয় হয়েছে — ড্যাশবোর্ডে নিয়ে যাওয়া হচ্ছে…",
      goToDashboard: "ড্যাশবোর্ডে যান",
    },
    forgot: {
      title: "পাসওয়ার্ড ভুলে গেছেন",
      subtitle: "আপনার ইমেইল দিন — রিসেট লিঙ্ক পাঠানো হবে।",
      email: "ইমেইল",
      submit: "রিসেট লিঙ্ক পাঠান",
      sentNote: "যদি এই ইমেইল দিয়ে কোনো অ্যাকাউন্ট থাকে, তাহলে রিসেট লিঙ্ক পাঠানো হয়েছে।",
      backToLogin: "লগ ইনে ফিরে যান",
    },
    reset: {
      title: "নতুন পাসওয়ার্ড",
      subtitle: "নতুন পাসওয়ার্ড দিন। রিসেট হলে পুরনো সব সেশন বাতিল হবে।",
      password: "নতুন পাসওয়ার্ড",
      confirmPassword: "নতুন পাসওয়ার্ড নিশ্চিত করুন",
      submit: "পাসওয়ার্ড রিসেট করুন",
      invalidLink: "লিঙ্কটি অবৈধ বা মেয়াদোত্তীর্ণ। নতুন লিঙ্কের জন্য আবার চেষ্টা করুন।",
      done: "পাসওয়ার্ড পরিবর্তন হয়েছে। এখন নতুন পাসওয়ার্ড দিয়ে লগ ইন করুন।",
      loginNow: "লগ ইন করুন",
    },
    completeProfile: {
      title: "প্রোফাইল সম্পূর্ণ করুন",
      subtitle: "ড্যাশবোর্ড ব্যবহারের আগে ফোন নম্বর দরকার।",
      name: "পুরো নাম",
      nameHint: "Google অ্যাকাউন্ট থেকে নাম পাওয়া যায়নি",
      phone: "ফোন নম্বর",
      phoneHint: "উদাহরণ: 01712345678 বা +8801712345678",
      submit: "সম্পূর্ণ করুন",
      welcome: "স্বাগতম",
    },
    errors: {
      invalid_credentials: "ইমেইল বা পাসওয়ার্ড সঠিক নয়।",
      email_not_verified: "ইমেইল এখনো যাচাই হয়নি — নতুন একটি ৬ সংখ্যার কোড ইমেইলে পাঠানো হয়েছে।",
      registration_failed: "এই তথ্য দিয়ে নিবন্ধন সম্পন্ন করা যায়নি।",
      validation_failed: "কিছু ঘর সঠিকভাবে পূরণ হয়নি।",
      name_required: "নাম দিতে হবে।",
      name_too_long: "নামটি খুব লম্বা।",
      email_required: "ইমেইল দিতে হবে।",
      email_invalid: "সঠিক ইমেইল দিন।",
      phone_required: "ফোন নম্বর দিতে হবে।",
      phone_invalid: "সঠিক ফোন নম্বর দিন (১০–১৫ ডিজিট)।",
      password_required: "পাসওয়ার্ড দিতে হবে।",
      password_too_short: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।",
      password_too_long: "পাসওয়ার্ড খুব লম্বা।",
      password_weak: "পাসওয়ার্ডে অক্ষর ও সংখ্যা — দুটোই থাকতে হবে।",
      password_mismatch: "দুটি পাসওয়ার্ড মিলছে না।",
      confirm_password_required: "পাসওয়ার্ড আবার দিতে হবে।",
      phone_in_use: "এই ফোন নম্বর আগেই ব্যবহৃত হয়েছে।",
      code_invalid: "কোড সঠিক নয় — ইমেইলের কোডটি আবার দেখে চেষ্টা করুন।",
      code_expired: "কোডের মেয়াদ শেষ — নতুন ইমেইল পাঠিয়ে সর্বশেষ কোডটি ব্যবহার করুন।",
      code_locked: "অনেকবার ভুল কোড দেওয়া হয়েছে — নতুন ইমেইল পাঠিয়ে আবার চেষ্টা করুন।",
      rate_limited: "অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করুন।",
      forbidden: "এই অংশটি শুধু Owner-এর জন্য।",
      account_suspended: "এই অ্যাকাউন্ট সাময়িকভাবে স্থগিত রয়েছে।",
      generic: "কিছু একটা সমস্যা হয়েছে — আবার চেষ্টা করুন।",
      google_unavailable: "Google লগ ইন এই পরিবেশে চালু নেই।",
    },
    actions: {
      logout: "লগ আউট",
      dashboard: "ড্যাশবোর্ড",
    },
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
    login: "Log in",
    register: "Register",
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
  auth: {
    login: {
      title: "Log in",
      subtitle: "Sign in to your KAQJ ROBO account.",
      email: "Email",
      password: "Password",
      submit: "Log in",
      forgot: "Forgot your password?",
      noAccount: "No account yet?",
      registerLink: "Register",
      google: "Continue with Google",
    },
    register: {
      title: "Create an account",
      subtitle: "After registering we will email you a 6-digit verification code — enter it to verify your email and reach the dashboard.",
      name: "Full name",
      email: "Email",
      phone: "Phone number",
      phoneHint: "Example: 01712345678 or +8801712345678",
      password: "Password",
      passwordHint: "At least 8 characters, with letters and numbers",
      confirmPassword: "Confirm password",
      submit: "Register",
      haveAccount: "Already have an account?",
      loginLink: "Log in",
    },
    verifyCode: {
      title: "Verify your email",
      subtitle: "Enter the 6-digit code from the email we sent.",
      email: "Email",
      code: "Verification code",
      codeHint: "The 6-digit code from your email",
      submit: "Verify code",
      resend: "Resend email",
      resendIn: "You can resend in {seconds}s",
      resendSent: "A new code is on its way — the previous code was invalidated; check your inbox.",
      unverifiedNotice: "Your email is not verified yet. A new 6-digit verification code has been sent to your email.",
      success: "Email verified!",
      successBody: "Your account is now active — taking you to the dashboard…",
      goToDashboard: "Go to dashboard",
    },
    forgot: {
      title: "Forgot password",
      subtitle: "Enter your email and we will send a reset link.",
      email: "Email",
      submit: "Send reset link",
      sentNote: "If an account exists for this email, a reset link has been sent.",
      backToLogin: "Back to login",
    },
    reset: {
      title: "New password",
      subtitle: "Choose a new password. Resetting signs out every existing session.",
      password: "New password",
      confirmPassword: "Confirm password",
      submit: "Reset password",
      invalidLink: "This link is invalid or expired. Request a new one.",
      done: "Password changed. Now log in with your new password.",
      loginNow: "Log in",
    },
    completeProfile: {
      title: "Complete your profile",
      subtitle: "A phone number is required before you can use the dashboard.",
      name: "Full name",
      nameHint: "Your name was not provided by the Google account",
      phone: "Phone number",
      phoneHint: "Example: 01712345678 or +8801712345678",
      submit: "Continue",
      welcome: "Welcome",
    },
    errors: {
      invalid_credentials: "Email or password is incorrect.",
      email_not_verified: "Your email is not verified yet — a new 6-digit code has been emailed to you.",
      registration_failed: "Registration could not be completed with these details.",
      validation_failed: "Some fields were not filled in correctly.",
      name_required: "Name is required.",
      name_too_long: "The name is too long.",
      email_required: "Email is required.",
      email_invalid: "Enter a valid email address.",
      phone_required: "Phone number is required.",
      phone_invalid: "Enter a valid phone number (10–15 digits).",
      password_required: "Password is required.",
      password_too_short: "Password must be at least 8 characters.",
      password_too_long: "Password is too long.",
      password_weak: "Password must contain both letters and numbers.",
      password_mismatch: "The two passwords do not match.",
      confirm_password_required: "Please confirm the password.",
      phone_in_use: "This phone number is already in use.",
      code_invalid: "That code is not correct — check the code in your email and try again.",
      code_expired: "The code has expired — request a new email and use the latest code.",
      code_locked: "Too many wrong codes were entered — request a new email and try again.",
      rate_limited: "Too many attempts — please wait a moment and try again.",
      forbidden: "This area is restricted to the owner.",
      account_suspended: "This account is currently suspended.",
      generic: "Something went wrong — please try again.",
      google_unavailable: "Google login is not enabled in this environment.",
    },
    actions: {
      logout: "Log out",
      dashboard: "Dashboard",
    },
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
