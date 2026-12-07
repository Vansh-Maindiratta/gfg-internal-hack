function Dashboard({ user, form, hasProfile, onEditProfile }) {
  const monthlyIncome = Number(form.allowance || 0) + Number(form.stipend || 0)
  const availableAfterBills = monthlyIncome - Number(form.fixedBills || 0)

  return (
    <main className="dashboard" id="dashboard">
      <nav className="dashboard-nav" aria-label="Dashboard navigation">
        <a className="dashboard-nav-link active" href="#dashboard">Overview</a>
        <a className="dashboard-nav-link" href="#monthly-plan">Monthly plan</a>
        <button className="dashboard-nav-action" type="button" onClick={onEditProfile}>
          {hasProfile ? 'Edit my plan' : 'Set up my plan'} <span>↗</span>
        </button>
      </nav>

      <section className="dashboard-welcome">
        <div>
          <div className="eyebrow"><span /> YOUR SPROUT DASHBOARD</div>
          <h1>Welcome{user.name ? `, ${user.name.split(' ')[0]}` : ' back'}.</h1>
          <p>{hasProfile ? 'Here’s a clear view of your money this month.' : 'Your account is ready. Set up a monthly plan to get started.'}</p>
        </div>
        <div className="dashboard-mark">✳</div>
      </section>

      <section className="dashboard-cards" aria-label="Monthly overview">
        <article className="dashboard-card">
          <span>MONTHLY INCOME</span>
          <strong>₹{monthlyIncome.toLocaleString('en-IN')}</strong>
          <small>Allowance + stipend</small>
        </article>
        <article className="dashboard-card">
          <span>FIXED BILLS</span>
          <strong>₹{Number(form.fixedBills || 0).toLocaleString('en-IN')}</strong>
          <small>Regular monthly costs</small>
        </article>
        <article className="dashboard-card highlight">
          <span>AFTER FIXED BILLS</span>
          <strong>₹{availableAfterBills.toLocaleString('en-IN')}</strong>
          <small>Before savings and day to day spending</small>
        </article>
      </section>

      <section className="dashboard-plan" id="monthly-plan">
        <div>
          <div className="eyebrow"><span /> MONTHLY PLAN</div>
          <h2>{hasProfile ? 'Your plan, at your pace.' : 'Start with the basics.'}</h2>
          <p>{hasProfile
            ? `Your savings goal is ₹${Number(form.savingsGoal || 0).toLocaleString('en-IN')} per month. Update your numbers whenever life changes.`
            : 'Add your monthly income, bills, and savings goal to see a useful snapshot here.'}</p>
        </div>
        <button type="button" onClick={onEditProfile}>{hasProfile ? 'Update plan' : 'Build my plan'} <span>↗</span></button>
      </section>
    </main>
  )
}

export default Dashboard
