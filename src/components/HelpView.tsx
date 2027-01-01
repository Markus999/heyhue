import { useMemo, useState } from 'react'
import { RESET_METHODS } from '../lib/deviceReset'
import { renderMarkdown } from '../lib/markdown'

import overviewDoc from '../../documentation/overview.md?raw'
import devicesDoc from '../../documentation/devices.md?raw'
import groupsDoc from '../../documentation/groups.md?raw'
import scenesDoc from '../../documentation/scenes.md?raw'
import automationsDoc from '../../documentation/automations.md?raw'
import entertainmentDoc from '../../documentation/entertainment.md?raw'
import huephoriaDoc from '../../documentation/huephoria.md?raw'
import eventStreamDoc from '../../documentation/eventstream.md?raw'
import apiSandboxDoc from '../../documentation/api-sandbox.md?raw'
import aboutDoc from '../../documentation/about.md?raw'

const VIEW_DOCS: { id: string; label: string; content: string }[] = [
  { id: 'overview', label: 'Overview', content: overviewDoc },
  { id: 'devices', label: 'Devices', content: devicesDoc },
  { id: 'groups', label: 'Groups', content: groupsDoc },
  { id: 'scenes', label: 'Scenes', content: scenesDoc },
  { id: 'automations', label: 'Automations', content: automationsDoc },
  { id: 'entertainment', label: 'Entertainment', content: entertainmentDoc },
  { id: 'huephoria', label: 'Huephoria', content: huephoriaDoc },
  { id: 'eventStream', label: 'EventStream', content: eventStreamDoc },
  { id: 'apiSandbox', label: 'API Sandbox', content: apiSandboxDoc },
]

const ABOUT_DOC = { id: 'about', label: 'About', content: aboutDoc }
const HELP_DOCS = [...VIEW_DOCS, ABOUT_DOC]

const DOC_ASSET_MODULES = import.meta.glob<string>('../../documentation/assets/**/*.{png,jpg,jpeg,gif,svg,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
})
const DOC_ASSET_URLS = new Map(
  Object.entries(DOC_ASSET_MODULES).map(([path, url]) => [path.replace('../../documentation/', ''), url]),
)
function resolveDocImageSrc(src: string): string {
  if (/^(https?:|data:)/.test(src)) return src
  return DOC_ASSET_URLS.get(src) ?? src
}

type HelpTab = (typeof HELP_DOCS)[number]['id'] | 'methods'

export function HelpView() {
  const [tab, setTab] = useState<HelpTab>(VIEW_DOCS[0].id)
  const activeDoc = HELP_DOCS.find((d) => d.id === tab)
  const renderedDoc = useMemo(() => (activeDoc ? renderMarkdown(activeDoc.content, resolveDocImageSrc) : null), [activeDoc])

  return (
    <div>
      <div className="box-tabs">
        {VIEW_DOCS.map((doc) => (
          <button key={doc.id} type="button" className={tab === doc.id ? 'active' : undefined} onClick={() => setTab(doc.id)}>
            {doc.label}
          </button>
        ))}
        <button type="button" className={tab === 'methods' ? 'active' : undefined} onClick={() => setTab('methods')}>
          All reset methods
        </button>
        <button type="button" className={tab === ABOUT_DOC.id ? 'active' : undefined} onClick={() => setTab(ABOUT_DOC.id)}>
          {ABOUT_DOC.label}
        </button>
      </div>

      {activeDoc && (
        <div className="content-box">
          <div className="help-doc">{renderedDoc}</div>
        </div>
      )}

      {tab === 'methods' && (
        <div className="content-box">
          <ul>
            {RESET_METHODS.map((method) => (
              <li key={method.id}>
                <strong>{method.title}</strong> {method.detail}{' '}
                {method.official ? '(Official Philips method.)' : "(Commonly reported, not from Philips' own docs.)"}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
