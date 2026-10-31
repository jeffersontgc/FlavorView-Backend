export function getSkip(take: number, page: number): number {
  return (page - 1) * take;
}

export function formatResponse(page: number, take: number, total: number) {
  const lastPage = Math.ceil(total / take);
  const nextPage = page + 1 > lastPage ? null : page + 1;
  const prevPage = page - 1 < 1 ? null : page - 1;

  return {
    total,
    currentPage: page,
    nextPage: nextPage,
    prevPage: prevPage,
    lastPage: lastPage,
  };
}

export function sanitizeSearchTerm(search: string): string {
  return search.replace(/[\\%_]/g, '\\$&');
}
