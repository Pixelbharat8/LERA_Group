"use client";

import { useState, useEffect } from "react";
import { useLanguage } from "../context/LanguageContext";
import Header from "../components/Header";
import Footer from "../components/Footer";
import { publicFetch } from "../../lib/api";

interface FAQ {
  id: string;
  question: string;
  questionVi?: string | null;
  questionVI?: string | null;
  answer: string;
  answerVi?: string | null;
  answerVI?: string | null;
  category?: string;
  order?: number;
}

// No built-in FAQs. The ten that used to sit here were invented copy (teacher certifications,
// class sizes, payment plans, online classes ...) presented as LERA's answers. The page shows
// only what the FAQ editor has published; with none, it says so and points to Contact.

// The API emits questionVI/answerVI (entity field names); older payloads used questionVi/answerVi.
const viQuestion = (f: FAQ) => f.questionVI || f.questionVi || f.question || "";
const viAnswer = (f: FAQ) => f.answerVI || f.answerVi || f.answer || "";

export default function FAQPage() {
  const { language } = useLanguage();
  const isVietnamese = language === "VI";
  const [faqs, setFaqs] = useState<FAQ[]>([]);
  const [loading, setLoading] = useState(true);
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    fetchFAQs();
  }, []);

  const fetchFAQs = async () => {
    try {
      const data = await publicFetch("/api/faqs/public");
      setFaqs(Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : []);
    } catch (error) {
      console.error("Error fetching FAQs:", error);
      setFaqs([]);
    } finally {
      setLoading(false);
    }
  };

  const categories = ["all", ...Array.from(new Set(faqs.map((faq) => faq.category || "General")))];

  const filteredFAQs = faqs.filter((faq) => {
    const matchesCategory = selectedCategory === "all" || faq.category === selectedCategory;
    const question = (isVietnamese ? viQuestion(faq) : faq.question) || "";
    const answer = (isVietnamese ? viAnswer(faq) : faq.answer) || "";
    const matchesSearch =
      question.toLowerCase().includes(searchTerm.toLowerCase()) ||
      answer.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const t = {
    title: isVietnamese ? "Câu Hỏi Thường Gặp" : "Frequently Asked Questions",
    subtitle: isVietnamese
      ? "Tìm câu trả lời cho các câu hỏi phổ biến về LERA Academy"
      : "Find answers to common questions about LERA Academy",
    searchPlaceholder: isVietnamese ? "Tìm kiếm câu hỏi..." : "Search questions...",
    allCategories: isVietnamese ? "Tất cả" : "All",
    noResults: isVietnamese ? "Không tìm thấy câu hỏi nào" : "No questions found",
    stillHaveQuestions: isVietnamese ? "Vẫn còn thắc mắc?" : "Still have questions?",
    contactUsText: isVietnamese
      ? "Không tìm thấy câu trả lời? Liên hệ với chúng tôi để được hỗ trợ."
      : "Can't find what you're looking for? Contact us for help.",
    contactButton: isVietnamese ? "Liên Hệ Chúng Tôi" : "Contact Us",
  };

  const faqJsonLd = faqs.length > 0 ? {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: { "@type": "Answer", text: f.answer },
    })),
  } : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-purple-50">
      {faqJsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c") }} />
      )}
      <Header />

      {/* Hero Section */}
      <section className="relative bg-gradient-to-r from-blue-600 to-purple-600 text-white py-20">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="container mx-auto px-4 relative z-10">
          <div className="max-w-3xl mx-auto text-center">
            <h1 className="text-5xl md:text-6xl font-extrabold mb-4">{t.title}</h1>
            <p className="text-xl text-blue-100">{t.subtitle}</p>
          </div>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-16 bg-gradient-to-t from-blue-50 to-transparent"></div>
      </section>

      {/* Search and Filter */}
      <section className="py-8 bg-white shadow-sm sticky top-0 z-40">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1">
                <div className="relative">
                  <input
                    type="text"
                    placeholder={t.searchPlaceholder}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full px-4 py-3 pl-12 border border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  />
                  <span className="absolute left-4 top-1/2 transform -translate-y-1/2 text-gray-400">
                    🔍
                  </span>
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                {categories.map((category) => (
                  <button
                    key={category}
                    onClick={() => setSelectedCategory(category)}
                    className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                      selectedCategory === category
                        ? "bg-blue-600 text-white shadow-md"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {category === "all" ? t.allCategories : category}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ List */}
      <section className="py-16">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            {loading ? (
              <div className="text-center py-12">
                <div className="animate-spin w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full mx-auto mb-4"></div>
                <p className="text-gray-500">Loading FAQs...</p>
              </div>
            ) : faqs.length === 0 ? (
              <div className="text-center py-12">
                <h3 className="text-xl font-semibold text-gray-900 mb-2">
                  {isVietnamese ? "Chưa có câu hỏi nào được đăng" : "No questions have been published yet"}
                </h3>
                <p className="text-gray-500">
                  {isVietnamese ? "Vui lòng liên hệ với chúng tôi — chúng tôi sẵn sàng giải đáp." : "Please contact us — we are happy to answer anything."}
                </p>
              </div>
            ) : filteredFAQs.length === 0 ? (
              <div className="text-center py-12">
                <div className="text-6xl mb-4">🤔</div>
                <h3 className="text-xl font-semibold text-gray-900 mb-2">{t.noResults}</h3>
                <p className="text-gray-500">Try adjusting your search or filter.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredFAQs.map((faq, index) => (
                  <div
                    key={faq.id}
                    className={`bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden transition-all duration-300 ${
                      openIndex === index ? "shadow-lg ring-2 ring-blue-100" : ""
                    }`}
                  >
                    <button
                      onClick={() => setOpenIndex(openIndex === index ? null : index)}
                      className="w-full px-6 py-5 text-left flex items-center justify-between hover:bg-gray-50 transition-colors"
                    >
                      <div className="flex items-center gap-4 flex-1">
                        <span className="flex-shrink-0 w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-semibold text-sm">
                          {index + 1}
                        </span>
                        <h3 className="text-lg font-semibold text-gray-900 pr-4">
                          {isVietnamese ? viQuestion(faq) : faq.question}
                        </h3>
                      </div>
                      <span
                        className={`flex-shrink-0 w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center transition-transform duration-300 ${
                          openIndex === index ? "rotate-180 bg-blue-100" : ""
                        }`}
                      >
                        <svg
                          className="w-5 h-5 text-gray-600"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M19 9l-7 7-7-7"
                          />
                        </svg>
                      </span>
                    </button>
                    <div
                      className={`overflow-hidden transition-all duration-300 ${
                        openIndex === index ? "max-h-96" : "max-h-0"
                      }`}
                    >
                      <div className="px-6 pb-5 pl-[4.5rem]">
                        <p className="text-gray-600 leading-relaxed">
                          {isVietnamese ? viAnswer(faq) : faq.answer}
                        </p>
                        {faq.category && (
                          <span className="inline-block mt-3 px-3 py-1 bg-blue-50 text-blue-600 text-sm rounded-full">
                            {faq.category}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Contact CTA */}
      <section className="py-16 bg-gradient-to-r from-blue-600 to-purple-600">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl mx-auto text-center text-white">
            <h2 className="text-3xl font-bold mb-4">{t.stillHaveQuestions}</h2>
            <p className="text-blue-100 mb-8">{t.contactUsText}</p>
            <a
              href="/contact"
              className="inline-flex items-center gap-2 px-8 py-4 bg-white text-blue-600 font-semibold rounded-full hover:bg-blue-50 transition-colors shadow-lg"
            >
              {t.contactButton}
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M17 8l4 4m0 0l-4 4m4-4H3"
                />
              </svg>
            </a>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
