import { useLibrary } from '../state/library'
import { LogoMark, Icon } from '../components/Icon'
import { navigate } from '../lib/router'

export function Onboarding(): JSX.Element {
  const addFolder = useLibrary((s) => s.addFolder)
  const scanning = useLibrary((s) => s.scanning)
  const progress = useLibrary((s) => s.scanProgress)

  return (
    <div className="onboarding">
      <div className="onboarding-aurora" />
      <div className="onboarding-inner">
        <span className="onboarding-logo">
          <LogoMark size={72} />
        </span>
        <span className="eyebrow">CAT MUSIC · DESKTOP</span>
        <h1>让房间，先有声音。</h1>
        <p className="onboarding-lead">
          选择一个音乐文件夹，Cat Music 会自动整理专辑、歌手、封面与歌词。
          文件留在本机，只为你播放。
        </p>

        {scanning ? (
          <div className="onboarding-scan">
            <div className="onboarding-scan-head">
              <span className="pulse-dot" />
              {progress?.phase === 'parsing'
                ? `正在读取 ${progress.done} / ${progress.total}`
                : '正在查找音乐文件…'}
            </div>
            <div className="onboarding-scan-track">
              <div
                className="onboarding-scan-fill"
                style={{ width: progress && progress.total > 0 ? `${(progress.done / progress.total) * 100}%` : '26%' }}
              />
            </div>
          </div>
        ) : (
          <button className="btn primary large" onClick={() => void addFolder()}>
            <Icon name="folder" size={18} />
            选择音乐文件夹
          </button>
        )}

        {!scanning && (
          <button className="btn ghost large onboarding-online" onClick={() => navigate('online')}>
            <Icon name="globe" size={17} />
            先去在线音乐找歌
          </button>
        )}

        <div className="onboarding-features">
          <div>
            <Icon name="disc" size={18} />
            <span>自动整理专辑与歌手</span>
          </div>
          <div>
            <Icon name="lyrics" size={18} />
            <span>内嵌与 .lrc 歌词</span>
          </div>
          <div>
            <Icon name="heart" size={18} />
            <span>喜欢与自建歌单</span>
          </div>
          <div>
            <Icon name="sparkles" size={18} />
            <span>极光、浮尘与逐字歌词</span>
          </div>
        </div>

        <p className="onboarding-foot">支持 MP3 · FLAC · M4A · WAV · OGG · APE</p>
      </div>
    </div>
  )
}
