import { useState } from 'react'
import { AppearanceCard } from './components/AppearanceCard'
import { AutostartToggle } from './components/AutostartToggle'
import { BrightnessControl } from './components/BrightnessControl'
import { ColorControl } from './components/ColorControl'
import { GroupMembers } from './components/GroupMembers'
import { LanguageSelect } from './components/LanguageSelect'
import { NightLightRow } from './components/NightLightRow'
import { PowerToggle } from './components/PowerToggle'
import { StatusHeader } from './components/StatusHeader'
import { StripsSection } from './components/StripsSection'
import { TabBar } from './components/TabBar'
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
  const { state, strips, views, toasts, onError, serviceReady, statusOf } = useControls()
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  // A tab that disappeared (strip removed, group split) falls back to the first one.
  const view = views.find((v) => v.key === selectedKey) ?? views[0] ?? null
  const status = statusOf(view)
  const disabled = !status.controlsEnabled
  const target = view?.target ?? null

  return (
    <main className="app">
      <StatusHeader status={status} />
      {showTabs(views) && view && <TabBar views={views} selected={view.key} onSelect={setSelectedKey} />}
      {/* Keyed by tab, so a drag in progress never sends to the next tab. */}
      <div key={view?.key ?? 'none'} className="stack" role={showTabs(views) ? 'tabpanel' : undefined}>
        <PowerToggle target={target} power={view?.power ?? null} disabled={disabled} onError={onError} />
        <ColorControl target={target} color={view?.color ?? null} mixed={view?.mixedColor} disabled={disabled} onError={onError} />
        <BrightnessControl
          target={target}
          brightness={view?.brightness ?? null}
          mixed={view?.mixedBrightness}
          disabled={disabled}
          onError={onError}
        />
        {view && strips && view.tab.kind === 'group' && (
          <GroupMembers view={view} strips={strips} serviceReady={serviceReady} onError={onError} />
        )}
        <NightLightRow
          active={state?.night_light.active ?? null}
          tab={view?.tab ?? null}
          enabled={view?.nightLight ?? false}
          serviceReady={serviceReady}
          onError={onError}
        />
      </div>
      <StripsSection strips={strips} state={state} serviceReady={serviceReady} onError={onError} />
      <AutostartToggle onError={onError} />
      <LanguageSelect onError={onError} />
      <AppearanceCard onError={onError} />
      <Toasts toasts={toasts} />
    </main>
  )
}
