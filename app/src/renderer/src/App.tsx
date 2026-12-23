import { useState } from 'react'
import { AppearanceCard } from './components/AppearanceCard'
import { AutostartToggle } from './components/AutostartToggle'
import { GroupMembers } from './components/GroupMembers'
import { LanguageSelect } from './components/LanguageSelect'
import { StatusHeader } from './components/StatusHeader'
import { StripsSection } from './components/StripsSection'
import { followsScreen } from './components/ScreenSyncCard'
import { TabBar } from './components/TabBar'
import { TabControls } from './components/TabControls'
import { Toasts } from './components/Toasts'
import { I18nProvider } from './i18n/I18nProvider'
import { showTabs } from './lib/tabView'
import { useControls } from './lib/useControls'

export function App() {
  return (
    <I18nProvider>
      <MainWindow />
    </I18nProvider>
  )
}

function MainWindow() {
  const { state, strips, screenSync, views, toasts, onError, serviceReady, statusOf } = useControls()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  // A tab that disappeared (strip removed, group split) falls back to the first one.
  const view = views.find((v) => v.key === selectedKey) ?? views[0] ?? null
  const status = statusOf(view)

  return (
    <main className="app">
      <StatusHeader status={status} />
      {showTabs(views) && view && <TabBar views={views} selected={view.key} onSelect={setSelectedKey} />}
      {/* Keyed by tab, so a drag in progress never sends to the next tab. */}
      <div key={view?.key ?? 'none'} className="stack" role={showTabs(views) ? 'tabpanel' : undefined}>
        <TabControls
          view={view}
          nightLightActive={state?.night_light.active ?? null}
          controlsEnabled={status.controlsEnabled}
          serviceReady={serviceReady}
          screenSync={screenSync}
          order="window"
          onError={onError}
        >
          {view && strips && view.tab.kind === 'group' && (
            <GroupMembers
              view={view}
              strips={strips}
              serviceReady={serviceReady}
              followsScreen={followsScreen(screenSync, view)}
              onError={onError}
            />
          )}
        </TabControls>
      </div>
      <StripsSection strips={strips} state={state} serviceReady={serviceReady} onError={onError} />
      <AutostartToggle onError={onError} />
      <LanguageSelect onError={onError} />
      <AppearanceCard onError={onError} />
      <Toasts toasts={toasts} />
    </main>
  )
}
