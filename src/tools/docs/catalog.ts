export interface BitrixDocsToolField {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  defaultValue?: string | number | null;
}

export interface BitrixDocsToolDefinition {
  name: string;
  description: string;
  output: string;
  workflow: string;
  fields: BitrixDocsToolField[];
}

export const BITRIX_DOCS_TOOLS: BitrixDocsToolDefinition[] = [
  {
    name: 'bitrix-search',
    description:
      'Search Bitrix24 REST docs by natural-language query and return a short plain-text list of matches (method/event/article/app doc) with name, type, and brief description.',
    output:
      'Plain text list of matches with exact names/titles for follow-up documentation calls.',
    workflow:
      'Use this first. Then pass the exact result name or title into one of the details tools.',
    fields: [
      { name: 'query', type: 'string', required: true },
      { name: 'limit', type: 'integer | null', required: false, defaultValue: null },
      {
        name: 'doc_type',
        type: 'method[] | event[] | other[] | app_development_docs[] | null',
        required: false,
        defaultValue: null,
        description: 'Optional filter by documentation type.',
      },
    ],
  },
  {
    name: 'bitrix-app-development-doc-details',
    description:
      'Fetch Bitrix24 app development documentation by exact title. Returns plain text labeled fields: Title, URL, Module, Category, Description, Content.',
    output: 'Plain text labeled fields without Markdown.',
    workflow:
      'Use bitrix-search with doc_type=app_development_docs first, then pass the exact title here.',
    fields: [{ name: 'title_or_hint', type: 'string', required: true }],
  },
  {
    name: 'bitrix-method-details',
    description:
      'Get details for a Bitrix24 REST method by exact name. Returns plain text with parameters, returns, errors, and examples.',
    output: 'Plain text with labeled sections for method reference.',
    workflow:
      'Use bitrix-search first, then call this with the exact method name. Optional field narrows the response, and filter can limit params or examples.',
    fields: [
      { name: 'method', type: 'string', required: true },
      { name: 'field', type: 'string', required: false, defaultValue: 'all' },
      { name: 'filter', type: 'string | null', required: false, defaultValue: null },
    ],
  },
  {
    name: 'bitrix-article-details',
    description:
      'Fetch a non-method Bitrix24 documentation article by exact title. Returns Markdown with title, metadata, description, and content.',
    output: 'Markdown article content with metadata.',
    workflow:
      'Use bitrix-search with doc_type=other first, then pass the exact article title here.',
    fields: [{ name: 'title_or_hint', type: 'string', required: true }],
  },
  {
    name: 'bitrix-event-details',
    description:
      'Fetch Bitrix24 event documentation by exact event name. Returns Markdown with title, metadata, description, and content.',
    output: 'Markdown event documentation with metadata.',
    workflow:
      'Use bitrix-search with doc_type=event first, then pass the exact event name here.',
    fields: [{ name: 'title_or_hint', type: 'string', required: true }],
  },
];

export function listBitrixDocsTools(query?: string): BitrixDocsToolDefinition[] {
  if (!query) return BITRIX_DOCS_TOOLS;

  const needle = query.trim().toLowerCase();
  if (!needle) return BITRIX_DOCS_TOOLS;

  return BITRIX_DOCS_TOOLS.filter((tool) => {
    return (
      tool.name.toLowerCase().includes(needle) ||
      tool.description.toLowerCase().includes(needle) ||
      tool.workflow.toLowerCase().includes(needle) ||
      tool.fields.some((field) => field.name.toLowerCase().includes(needle))
    );
  });
}

export function getBitrixDocsTool(name: string): BitrixDocsToolDefinition | undefined {
  const needle = name.trim().toLowerCase();
  return BITRIX_DOCS_TOOLS.find((tool) => tool.name.toLowerCase() === needle);
}
