import { Badge, Card, Eyebrow } from "@/components/ui";
import { RATING_AREAS, ratingLabel, ratingTone, type Review } from "@/lib/performance";
import { Stars } from "./Forms";

/** The approved rating, shown to the employee after the cycle is shared. The suggestion for leadership stays hidden. */
export function ResultCard({ review, showSuggestion }: { review: Review; showSuggestion?: boolean }) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <Eyebrow>Your result</Eyebrow>
        {review.overall && <Badge tone={ratingTone(review.overall)}>{review.overall}/5 · {ratingLabel[review.overall]}</Badge>}
      </div>
      <div className="mt-3 grid gap-2">
        {RATING_AREAS.map(([k, l]) => (
          <div key={k} className="flex items-center justify-between gap-3"><span className="text-sm text-fg">{l}</span><Stars value={review.ratings[k] ?? 0} /></div>
        ))}
      </div>
      <p className="mt-4 border-t border-line-subtle pt-3 text-sm text-fg-secondary">{review.manager_comment}</p>
      {review.leadership_note && <p className="mt-2 text-xs text-muted">Leadership note: {review.leadership_note}</p>}
      {showSuggestion && review.suggestion !== "none" && <p className="mt-2 text-xs text-muted">Suggested: {review.suggestion}</p>}
    </Card>
  );
}
