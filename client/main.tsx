import { lazy, Suspense, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { LoaderCircle, Settings2 } from 'lucide-react'
import type { SiteConfig } from '../shared/types'
import { api, Header, Modal, Toast, message } from './ui'
import { CalculatorPage } from './calculator'
import './styles.css'
const Admin = lazy(() => import('./admin'))
const isAdmin = /^\/admin(\/|$)/.test(location.pathname)
function App() {
  const [config, setConfig] = useState<SiteConfig>()
  const [error, setError] = useState('')
  const [help, setHelp] = useState(false)
  const currentView = () => (location.hash === '#compare' ? 'compare' : 'calc')
  const [view, setView] = useState(currentView)
  useEffect(() => {
    let active = true
    api<SiteConfig>('public/config')
      .then((data) => {
        if (active) {
          setConfig(data)
          document.title = data.settings.title
        }
      })
      .catch((e) => {
        if (active) setError(message(e))
      })
    function change() {
      setView(currentView())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => {
      active = false
      window.removeEventListener('hashchange', change)
    }
  }, [])
  function go(v: string) {
    location.hash = v
    setView(v)
    window.scrollTo(0, 0)
  }
  const loading = (
    <div className="loading">
      <LoaderCircle className="spin" />
      正在读取配置…
    </div>
  )
  return (
    <>
      <div className="sky" aria-hidden="true" />
      <Header
        admin={isAdmin}
        title={config?.settings.title ?? document.title}
        help={() => setHelp(true)}
        view={view}
        switchView={go}
      />
      <main className="wrap">
        {error ? (
          <div className="panel empty">
            <p>{error}</p>
            <button className="primary" onClick={() => location.reload()}>
              重新加载
            </button>
          </div>
        ) : !config ? (
          loading
        ) : isAdmin ? (
          <Suspense fallback={loading}>
            <Admin />
          </Suspense>
        ) : (
          <CalculatorPage config={config} view={view} go={go} help={() => setHelp(true)} />
        )}
      </main>
      <footer className="wrap footer">
        <span>费用为估算值，实际扣费以中转站账单为准。</span>
        <div>
          <a href="https://github.com/Waffing/relay-rate" target="_blank" rel="noreferrer">
            GitHub
          </a>
          {!isAdmin && (
            <a href="/admin">
              <Settings2 size={14} />
              管理后台
            </a>
          )}
        </div>
      </footer>
      {help && (
        <Modal title="计算说明" close={() => setHelp(false)}>
          <div className="prose">
            {config?.settings.explanation && (
              <p style={{ whiteSpace: 'pre-wrap' }}>{config.settings.explanation}</p>
            )}
            <h3>单次实际花费</h3>
            <p>
              将输入量按缓存命中率拆成普通输入与缓存读取，分别乘以对应单价，再加上输出费用。若填写了缓存写入量，先从普通输入中扣除这部分，再按写入价计费。
            </p>
            <div className="formula">人民币花费 = 官方美元原价 × 中转倍率 × 每美元额度充值成本</div>
            <h3>等效满缓倍率</h3>
            <p>
              用相同模型、输入量和输出量，把所有输入都按缓存读取计价，充值基准固定为 1 元购买 1
              美元额度。实际花费除以这笔基准费用，即可得到等效倍率。
            </p>
            <div className="formula">等效倍率 = 实际花费 ÷ 满缓基准费用</div>
            <h3>输入与输出</h3>
            <p>
              1K 代表 1,000 个 tokens，官网单价以美元 / 百万 tokens 计。输出量应包括需要计费的推理
              tokens。仅在官网或管理员配置独立费率时显示档位。
            </p>
            <p>缓存命中率由你填写。所有计算和个人对比均在浏览器内进行，无需 API 密钥。</p>
          </div>
        </Modal>
      )}
      <Toast />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
