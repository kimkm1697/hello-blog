export const categories = [
  {
    "id": "product-platform",
    "label": "Product & Platform",
    "description": "프로덕트 전략, 플랫폼 PM, 제품 설계"
  },
  {
    "id": "data-personalization",
    "label": "Data & Personalization",
    "description": "CDP, 개인화, 마케팅 기술, 실험"
  },
  {
    "id": "business-building",
    "label": "Business & Building",
    "description": "개인 비즈니스, 사이드 프로젝트"
  },
  {
    "id": "journal",
    "label": "Journal",
    "description": "커리어 회고, 개인적인 생각과 배움"
  },
  {
    "id": "reading",
    "label": "Books",
    "description": "책을 읽고 남긴 후기와 날짜별 독서 기록"
  }
] as const;
export const categoryIds = ['product-platform', 'data-personalization', 'business-building', 'journal', 'reading'] as const;
export type CategoryId = typeof categoryIds[number];

// Book topics are independent of the article boards.
export const bookGenres = [
  { id: 'product-technology', label: 'Product & Technology' },
  { id: 'business-economics', label: 'Business & Economics' },
  { id: 'history-society', label: 'History & Society' },
  { id: 'science', label: 'Science' },
  { id: 'people-biography', label: 'People & Biography' },
  { id: 'fiction-essays', label: 'Fiction & Essays' },
  { id: 'career-growth', label: 'Career & Growth' },
  { id: 'other', label: 'Other' },
] as const;
export const bookGenreIds = ['product-technology', 'business-economics', 'history-society', 'science', 'people-biography', 'fiction-essays', 'career-growth', 'other'] as const;
