(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  await sleep(1200)
  const click = (label) => {
    const button = Array.from(document.querySelectorAll('button')).find((node) =>
      (node.textContent ?? '').trim().startsWith(label)
    )
    button?.click()
    return Boolean(button)
  }
  const steps = []
  steps.push(['在线音乐', click('在线音乐')])
  await sleep(700)
  steps.push(['歌曲', click('歌曲')])
  await sleep(700)
  steps.push(['设置', click('设置')])
  await sleep(900)
  steps.push(['在线音乐', click('在线音乐')])
  await sleep(1200)
  document.body.dataset.routeTest = JSON.stringify(steps)
  const log = document.createElement('pre')
  log.id = 'route-test-log'
  log.textContent = JSON.stringify({ steps, hash: location.hash, hasOnline: Boolean(document.querySelector('.online-search')) })
  log.style.cssText = 'position:fixed;left:280px;bottom:120px;z-index:99999;color:#d9ff57;background:#000;padding:10px;font:13px monospace'
  document.body.appendChild(log)
  return 'ok'
})()
