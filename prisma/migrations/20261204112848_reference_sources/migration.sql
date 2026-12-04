-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "content_fetcher" ADD VALUE 'DEV_API';
ALTER TYPE "content_fetcher" ADD VALUE 'STACKEXCHANGE_API';
ALTER TYPE "content_fetcher" ADD VALUE 'OPENALEX_API';
ALTER TYPE "content_fetcher" ADD VALUE 'ARXIV_API';
ALTER TYPE "content_fetcher" ADD VALUE 'MEDIAWIKI_API';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "search_provider" ADD VALUE 'DEV_SEARCH';
ALTER TYPE "search_provider" ADD VALUE 'STACKEXCHANGE_SEARCH';
ALTER TYPE "search_provider" ADD VALUE 'OPENALEX_SEARCH';
ALTER TYPE "search_provider" ADD VALUE 'ARXIV_SEARCH';
ALTER TYPE "search_provider" ADD VALUE 'WIKIPEDIA_SEARCH';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "source_type" ADD VALUE 'DEV_ARTICLE';
ALTER TYPE "source_type" ADD VALUE 'STACKEXCHANGE_ANSWER';
ALTER TYPE "source_type" ADD VALUE 'OPENALEX_ABSTRACT';
ALTER TYPE "source_type" ADD VALUE 'ARXIV_ABSTRACT';
ALTER TYPE "source_type" ADD VALUE 'WIKIPEDIA_ARTICLE';
