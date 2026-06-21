import { Link } from 'react-router-dom'

export function HelpPage() {
  return (
    <div className="page">
      <div className="helpHero card">
        <div className="helpHeroBody">
          <span className="pill">新手帮助</span>
          <h1>错题本使用指南</h1>
          <p className="muted">
            适合第一次使用的孩子和家长。下面把录入、审核、练习、查看结果这几步串起来，尽量让你一页就看明白。
          </p>
          <div className="row wrapRow">
            <Link className="btn" to="/capture">
              从录入开始
            </Link>
            <Link className="btnSecondary" to="/problems">
              查看错题
            </Link>
            <Link className="btnSecondary" to="/guardian">
              打开家长页
            </Link>
          </div>
        </div>
        <div className="helpHeroStats">
          <div className="stat">
            <div className="statLabel">孩子负责</div>
            <div className="statValue">录入 + 练习</div>
          </div>
          <div className="stat">
            <div className="statLabel">家长负责</div>
            <div className="statValue">审核 + 修正</div>
          </div>
          <div className="stat">
            <div className="statLabel">练习入口</div>
            <div className="statValue">随机 / 未掌握 / 知识点</div>
          </div>
          <div className="stat">
            <div className="statLabel">结果查看</div>
            <div className="statValue">历史记录逐题回看</div>
          </div>
        </div>
      </div>

      <div className="grid helpGridTwo">
        <div className="card form">
          <h2>孩子怎么用</h2>
          <div className="helpStepList">
            <div className="helpStepItem">
              <div className="helpStepNo">1</div>
              <div>
                <div className="helpStepTitle">录入错题</div>
                <div className="muted">进入“录入”页面拍照或上传图片，保存后会先生成草稿。</div>
              </div>
            </div>
            <div className="helpStepItem">
              <div className="helpStepNo">2</div>
              <div>
                <div className="helpStepTitle">等待家长审核</div>
                <div className="muted">家长修正题干、答案、题型后，把状态改成 ready，题目才会进入练习。</div>
              </div>
            </div>
            <div className="helpStepItem">
              <div className="helpStepNo">3</div>
              <div>
                <div className="helpStepTitle">开始练习</div>
                <div className="muted">可选随机练习、未掌握练习、按知识点练习，系统会优先生成同类变形题。</div>
              </div>
            </div>
            <div className="helpStepItem">
              <div className="helpStepNo">4</div>
              <div>
                <div className="helpStepTitle">回看结果</div>
                <div className="muted">练习结束后可在历史记录里查看逐题作答、标准答案和判题说明。</div>
              </div>
            </div>
          </div>
        </div>

        <div className="card form">
          <h2>家长怎么用</h2>
          <div className="helpStepList">
            <div className="helpStepItem">
              <div className="helpStepNo">1</div>
              <div>
                <div className="helpStepTitle">查看待审核错题</div>
                <div className="muted">进入“家长”页面，可以查看孩子录入的题，也可以看到拍照原图。</div>
              </div>
            </div>
            <div className="helpStepItem">
              <div className="helpStepNo">2</div>
              <div>
                <div className="helpStepTitle">修正题干与答案</div>
                <div className="muted">如果识别不准，可以手工修改题目、答案、知识点、错因，再保存为 ready。</div>
              </div>
            </div>
            <div className="helpStepItem">
              <div className="helpStepNo">3</div>
              <div>
                <div className="helpStepTitle">查看练习详情</div>
                <div className="muted">家长可以进入孩子练习记录，逐题查看作答情况，并直接跳回原题页面继续修正。</div>
              </div>
            </div>
            <div className="helpStepItem">
              <div className="helpStepNo">4</div>
              <div>
                <div className="helpStepTitle">看统计与成长</div>
                <div className="muted">可以查看知识点、掌握情况、近期练习表现，以及孩子的打卡成长状态。</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="card form">
        <h2>掌握状态怎么变化</h2>
        <div className="helpMasteryGrid">
          <div className="helpMasteryCard">
            <div className="helpMasteryTitle">未掌握</div>
            <div className="muted">最近答错，或者刚回退到需要重新练习的状态。</div>
          </div>
          <div className="helpMasteryArrow">答对一次</div>
          <div className="helpMasteryCard">
            <div className="helpMasteryTitle">练习中</div>
            <div className="muted">说明已经答对过一次，但还需要再稳定一次。</div>
          </div>
          <div className="helpMasteryArrow">再答对一次</div>
          <div className="helpMasteryCard">
            <div className="helpMasteryTitle">已掌握</div>
            <div className="muted">处于稳定掌握状态；如果后面再答错，会重新回到未掌握。</div>
          </div>
        </div>
      </div>

      <div className="grid helpGridTwo">
        <div className="card form">
          <h2>常见问题</h2>
          <div className="helpFaqList">
            <div className="helpFaqItem">
              <div className="helpFaqQ">为什么录入后不能立刻练习？</div>
              <div className="muted">因为错题需要先审核到 ready，避免识别错误直接进入练习。</div>
            </div>
            <div className="helpFaqItem">
              <div className="helpFaqQ">为什么有些练习题显示原题回退？</div>
              <div className="muted">说明这道题当前没有稳定生成同类变形题，系统会自动回退为原题，保证可以继续练习。</div>
            </div>
            <div className="helpFaqItem">
              <div className="helpFaqQ">判题为什么有时会忽略单位或标点？</div>
              <div className="muted">系统会智能忽略常见格式差异，比如中英文单位、无意义标点、多空答案分隔方式，但数值本身不同仍会判错。</div>
            </div>
            <div className="helpFaqItem">
              <div className="helpFaqQ">家长能不能直接改原题？</div>
              <div className="muted">可以，家长在错题详情页可以修改题干、答案、图片、知识点等信息，练习详情里也支持直接跳回原题页。</div>
            </div>
          </div>
        </div>

        <div className="card form">
          <h2>快捷入口</h2>
          <div className="helpLinkGrid">
            <Link className="helpLinkCard" to="/capture">
              <div className="helpLinkTitle">录入错题</div>
              <div className="muted">拍照、上传、裁剪并生成草稿</div>
            </Link>
            <Link className="helpLinkCard" to="/problems">
              <div className="helpLinkTitle">查看错题</div>
              <div className="muted">搜索、筛选、分页查看最新错题</div>
            </Link>
            <Link className="helpLinkCard" to="/practice">
              <div className="helpLinkTitle">开始练习</div>
              <div className="muted">随机练习、未掌握练习、按知识点练习</div>
            </Link>
            <Link className="helpLinkCard" to="/guardian">
              <div className="helpLinkTitle">家长中心</div>
              <div className="muted">审核错题、看练习记录和统计结果</div>
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
