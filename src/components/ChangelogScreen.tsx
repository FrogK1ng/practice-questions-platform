import { RELEASES } from '../data/releases'

interface ChangelogScreenProps {
  onBack: () => void
}

export function ChangelogScreen({ onBack }: ChangelogScreenProps) {
  return (
    <main className="shell practice-main release-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button type="button" className="text-button" onClick={onBack}>
          ← 返回首页
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">CHANGELOG / 版本更新公告</p>
        <h1>版本更新公告</h1>
        <p className="screen-lede">
          这里记录每个已发布版本的时间、版本号、新增功能与修复内容。当前版本是 {RELEASES[0]?.version}；新的记录会排在最上方。
        </p>
      </header>

      <ol className="release-list" aria-label="历次版本更新">
        {RELEASES.map((release, index) => {
          const headingId = `release-${release.version.replace(/[^a-zA-Z0-9]/g, '-')}`
          return (
            <li key={release.version}>
              <article className="panel release-note" aria-labelledby={headingId}>
                <header className="release-note__header">
                  <div className="release-note__meta">
                    <span className="release-version">{release.version}</span>
                    {index === 0 ? <span className="release-current">当前版本</span> : null}
                    <time className="release-date" dateTime={release.date}>
                      {release.date}
                    </time>
                  </div>
                  <h2 id={headingId}>{release.title}</h2>
                  <p className="release-summary">{release.summary}</p>
                </header>

                <div className="release-note__groups">
                  <section className="release-group" aria-labelledby={`${headingId}-features`}>
                    <h3 id={`${headingId}-features`}>新增功能</h3>
                    <ul>
                      {release.features.map((feature) => (
                        <li key={feature}>{feature}</li>
                      ))}
                    </ul>
                  </section>
                  <section className="release-group" aria-labelledby={`${headingId}-fixes`}>
                    <h3 id={`${headingId}-fixes`}>修复</h3>
                    {release.fixes.length > 0 ? (
                      <ul>
                        {release.fixes.map((fix) => (
                          <li key={fix}>{fix}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="release-group__empty">本版暂无修复记录。</p>
                    )}
                  </section>
                </div>
              </article>
            </li>
          )
        })}
      </ol>
    </main>
  )
}
