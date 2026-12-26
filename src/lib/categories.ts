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
  }
] as const;
export const categoryIds = ['product-platform', 'data-personalization', 'business-building', 'journal'] as const;
export type CategoryId = typeof categoryIds[number];
