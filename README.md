# Kevin's Notes

Product, Technology & Business 콘텐츠를 운영하는 Astro 블로그입니다.

## 글 발행

1. `src/content/posts/`에 고유 영문 파일명으로 Markdown 파일을 추가합니다.
2. 아래 형식으로 제목, 작성일, 카테고리, 본문을 입력합니다.
3. GitHub에서 main 브랜치에 커밋하면 GitHub Actions가 자동 배포합니다.

```yaml
---
title: 글 제목
description: 한 줄 요약
date: 2026-12-26
category: product-platform
tags: [Product]
---
여기에 글 본문을 작성합니다.
```

| category | 게시판 |
|---|---|
| product-platform | Product & Platform |
| data-personalization | Data & Personalization |
| business-building | Business & Building |
| journal | Journal |

`draft: true`는 게시글 목록과 사이트 발행에서 제외합니다. 단, 공개 GitHub 저장소의 파일과 이력은 외부에서 열람 가능하므로 회사 내부 정보나 비공개 초안은 커밋하지 마세요.

## 사이트 구조

- Home: 최근 글 및 카테고리
- Articles: 전체 및 카테고리별 글 목록
- Projects: 프로젝트 소개
- About: 블로그 소개

배포 주소: https://kimkm930529.github.io/hello-blog/

로컬 실행: `npm install`, `npm run dev`.
