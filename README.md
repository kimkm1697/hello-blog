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
- Articles: 일반 글 전체 및 카테고리별 상단 탭 (Books 제외)
- Books: 책 제목·저자·후기 작성 날짜·카테고리 목록, 분야별 필터, 제목·저자 검색, 연결된 공개 독서 기록
- Projects: 프로젝트 소개
- About: 블로그 소개

배포 주소: https://kimkm1697.github.io/hello-blog/

로컬 실행: `npm install`, `npm run dev`.

## Writing Studio

배포 후 `/hello-blog/admin/`에서 글 작성·수정, 게시판 선택, 기존 공개 글 불러오기, 사진 업로드, 책 후기와 날짜별 독서 기록을 관리합니다.

1. GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens에서 토큰을 생성합니다.
2. Repository access는 **Only select repositories → hello-blog**, Repository permissions는 **Contents: Read and write**만 지정합니다. 만료일을 설정하세요.
3. Writing Studio에서 토큰을 입력하여 연결합니다. 토큰은 탭 메모리에만 보관되며 새로고침하면 다시 연결해야 합니다. 토큰을 코드, 채팅, 마크다운 파일에 저장하지 마세요.
4. 글과 후기를 로컬 초안으로 먼저 저장하고, 공개할 글만 GitHub에 발행합니다. 업로드한 사진은 즉시 공개되므로 개인 정보나 파일의 위치 메타데이터에 주의하세요.
5. 공개 글의 수정은 현재 파일 SHA를 사용합니다. 외부 변경으로 충돌하면 초안을 백업하고 최신 파일을 다시 불러온 후 수정해야 합니다.
6. 책 후기 초안을 먼저 만들고 독서 기록을 연결하세요. 후기를 발행한 뒤 각 기록을 선택적으로 발행하면 공개 후기 페이지 하단에 날짜순으로 기록이 붙습니다.

**비공개 초안 및 독서 기록**은 브라우저 로컬 저장소에만 남으며 계정이나 기기 간 동기화되지 않습니다. 관리자 페이지에서 JSON 백업을 내보내고 가져올 수 있습니다. 공개 저장소에는 비밀 정보나 비공개 메모를 커밋하지 마세요. 관리자 페이지 자체는 공개 주소지만 GitHub API는 유효한 쓰기 권한을 요구합니다.

### 콘텐츠 종류

- 일반 글: `kind: article` (생략 가능), 기존 네 게시판 중 하나.
- 독서 후기: `kind: review`, `category: reading`, `bookTitle`, `bookAuthor`, `bookGenre` (분야, 생략 시 Other), `bookCover` (선택, 업로드한 이미지 경로).
- 날짜별 기록: `kind: reading-log`, `category: reading`, `parent: <후기 파일명에서 .md를 뺀 ID>`, `progress`. 메뉴와 전체 글 목록에는 독립적으로 나타나지 않고 해당 후기 아래에 표시합니다.

Books는 `/hello-blog/books/`에서 탐색할 수 있습니다. 책 후기 편집기의 분야 선택 및 표지 업로드를 이용하세요. 표지는 선택 항목이며 등록하면 후기 상세 페이지에 표시됩니다. 독서 기록은 연결된 후기 아래에만 나타납니다.

### 서식 편집과 링크 카드

본문에서 문단을 선택해 제목 1–3, 굵게, 기울임, 밑줄, 글자색, 인용 및 목록을 적용합니다. 글자색 메뉴의 첫 항목으로 돌아가면 색이 해제됩니다. 표 안에 커서를 두면 행·열 편집 메뉴가 열립니다. Tab으로 셀을 이동하고 ‘표 아래로’를 누르면 이어서 문단을 쓸 수 있습니다.

‘링크 카드’에서 웹 주소와 표시할 제목, 설명, 이미지를 지정합니다. 기존 카드를 두 번 누르면 수정할 수 있습니다. 외부 페이지의 정보를 자동으로 수집하지 않습니다. 주소만 넣으면 도메인을 제목으로 사용합니다.

초안과 발행 원문은 Markdown입니다. ‘Markdown 원문’으로 직접 편집할 수도 있습니다. 밑줄은 `<u>`, 색은 `<span class="ink-blue">` 등 지정된 태그로만 저장합니다. 일반 링크와 달리 카드는 별도 문단에 아래와 같이 저장합니다.

```markdown
[Astro 공식 문서![](/hello-blog/images/astro-guide.svg)](https://docs.astro.build/ko/ "card:Astro로 글을 관리하는 방법")
```

### 대표 이미지와 공유

일반 글과 독서 후기의 ‘대표 이미지’에서 JPG, PNG, WebP, AVIF 파일을 선택합니다. 브라우저가 중앙을 기준으로 1,200 × 630 JPEG를 만듭니다. ‘LinkedIn 공유 미리보기’로 먼저 확인하세요. ‘대표 이미지 업로드’는 사진을 즉시 공개 저장소에 올립니다. 글을 발행해야 해당 글에 적용됩니다. 업로드 후 ‘대표 이미지 해제’를 눌러도 저장소 파일은 남습니다. 책 표지와 본문 사진은 별도입니다.

직접 작성하는 경우 `thumbnail`에 `/hello-blog/images/파일명.jpg`를 지정하고 `thumbnailAlt`에 이미지 설명을 넣습니다. 이미지는 `public/images/`에 같은 규격으로 저장하세요. 지정하지 않으면 글 본문에 대표 사진이 표시되지 않으며 공유 시 블로그 기본 이미지가 사용됩니다. 공유 정보는 정적 HTML에 포함되며 배포 후 [LinkedIn Post Inspector](https://www.linkedin.com/post-inspector/)에 글 주소를 입력해 확인할 수 있습니다.

‘LinkedIn 공유 미리보기’ 안에 공유용 요약(`shareDescription`)을 따로 쓸 수 있습니다. 비워 두면 목록의 한 줄 요약이 사용됩니다. LinkedIn Post Inspector에서 권하는 길이는 100자 이상입니다.

‘함께 읽으면 좋은 글’은 게시판, 태그, 글 유형의 일치 여부를 점수로 계산해 최대 세 편까지 표시합니다. 동점은 최신순입니다. 자기 자신, 초안과 날짜별 독서 기록은 제외합니다.

검증은 `npm ci`, `npm test`, `npm run build` 순서로 진행합니다.
