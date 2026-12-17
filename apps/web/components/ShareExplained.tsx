// RR-93: the plain explanation of a share and the ranking, shown on the public Share Scoreboard and in the member portal.
export function ShareExplained() {
  return (
    <div className="panel" data-testid="scoreboard-explained" style={{ marginBottom: 20 }}><h2>What a share is and how the ranking works</h2>
      <p className="small" style={{ margin: '0 0 6px' }}>A share is when a member business posts about another member business on its own social media, email or website, putting that member in front of its audience. Members record each share in the member portal with the link to the post. Reposting another member in THE NET feed also counts.</p>
      <p className="small" style={{ margin: '0 0 6px' }}>The ranking lists member businesses by how many shares they gave this month. More shares of other members means a higher place; on a tie, the business that featured more different members ranks higher. Sharing your own business does not count, and a share without a link is not counted.</p>
      <p className="small" style={{ margin: 0 }}>The ranking starts over on the first of each month. Reach is the number the platform shows on a post, entered by the member; it does not change the ranking.</p>
    </div>
  );
}
