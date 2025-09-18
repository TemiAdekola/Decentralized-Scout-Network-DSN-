(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PLAYER-ID u101)
(define-constant ERR-INVALID-SCOUT-ID u102)
(define-constant ERR-INVALID-RATING u103)
(define-constant ERR-INVALID-SKILLS u104)
(define-constant ERR-NOT-VERIFIED u105)
(define-constant ERR-EVALUATION-NOT-FOUND u106)
(define-constant ERR-INVALID-TIMESTAMP u107)
(define-constant ERR-INVALID-WEIGHT u108)
(define-constant ERR-ALREADY-REVIEWED u109)
(define-constant ERR-INVALID-REVIEW u110)

(define-data-var next-eval-id uint u1)
(define-data-var admin principal tx-sender)
(define-data-var scout-registry-contract (optional principal) none)
(define-data-var reputation-engine-contract (optional principal) none)

(define-map evaluations
  { eval-id: uint }
  {
    player-id: principal,
    scout-id: principal,
    rating: uint,
    skills: (string-utf8 256),
    timestamp: uint,
    weight: uint,
    review-count: uint,
    total-review-score: uint
  }
)

(define-map reviews
  { eval-id: uint, reviewer-id: principal }
  { score: uint, timestamp: uint }
)

(define-read-only (get-evaluation (eval-id uint))
  (map-get? evaluations { eval-id: eval-id })
)

(define-read-only (get-review (eval-id uint) (reviewer-id principal))
  (map-get? reviews { eval-id: eval-id, reviewer-id: reviewer-id })
)

(define-read-only (get-evaluations-by-player (player-id principal) (start-id uint) (limit uint))
  (let
    (
      (end-id (+ start-id limit))
      (eval-ids (map (lambda (id) id) (list start-id (+ start-id u1) (+ start-id u2) (+ start-id u3) (+ start-id u4))))
    )
    (filter
      (lambda (id)
        (match (map-get? evaluations { eval-id: id })
          eval
          (is-eq (get player-id eval) player-id)
          false
        )
      )
      eval-ids
    )
  )
)

(define-read-only (get-scout-registry-contract)
  (var-get scout-registry-contract)
)

(define-read-only (get-reputation-engine-contract)
  (var-get reputation-engine-contract)
)

(define-private (validate-player-id (player-id principal))
  (if (not (is-eq player-id 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-PLAYER-ID))
)

(define-private (validate-scout-id (scout-id principal))
  (if (not (is-eq scout-id 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-SCOUT-ID))
)

(define-private (validate-rating (rating uint))
  (if (and (>= rating u1) (<= rating u10))
      (ok true)
      (err ERR-INVALID-RATING))
)

(define-private (validate-skills (skills (string-utf8 256)))
  (if (and (> (len skills) u0) (<= (len skills) u256))
      (ok true)
      (err ERR-INVALID-SKILLS))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-weight (weight uint))
  (if (<= weight u100)
      (ok true)
      (err ERR-INVALID-WEIGHT))
)

(define-private (validate-review-score (score uint))
  (if (and (>= score u1) (<= score u5))
      (ok true)
      (err ERR-INVALID-REVIEW))
)

(define-private (is-scout-verified (scout-id principal))
  (let ((registry (unwrap! (var-get scout-registry-contract) (err ERR-NOT-VERIFIED))))
    (contract-call? registry get-scout scout-id)))

(define-public (set-scout-registry-contract (contract-principal principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none (var-get scout-registry-contract)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-scout-id contract-principal))
    (var-set scout-registry-contract (some contract-principal))
    (ok true))
)

(define-public (set-reputation-engine-contract (contract-principal principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-none (var-get reputation-engine-contract)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-scout-id contract-principal))
    (var-set reputation-engine-contract (some contract-principal))
    (ok true))
)

(define-public (submit-evaluation
  (player-id principal)
  (rating uint)
  (skills (string-utf8 256))
  (weight uint))
  (let
    (
      (scout-id tx-sender)
      (eval-id (var-get next-eval-id))
      (scout-data (try! (is-scout-verified scout-id)))
    )
    (asserts! (get verified scout-data) (err ERR-NOT-VERIFIED))
    (try! (validate-player-id player-id))
    (try! (validate-scout-id scout-id))
    (try! (validate-rating rating))
    (try! (validate-skills skills))
    (try! (validate-weight weight))
    (map-set evaluations
      { eval-id: eval-id }
      {
        player-id: player-id,
        scout-id: scout-id,
        rating: rating,
        skills: skills,
        timestamp: block-height,
        weight: weight,
        review-count: u0,
        total-review-score: u0
      }
    )
    (var-set next-eval-id (+ eval-id u1))
    (let ((rep-contract (unwrap! (var-get reputation-engine-contract) (err ERR-NOT-AUTHORIZED))))
      (try! (contract-call? rep-contract update-rep scout-id u1)))
    (print { event: "evaluation-submitted", id: eval-id, player: player-id })
    (ok eval-id))
)

(define-public (review-evaluation (eval-id uint) (score uint))
  (let
    (
      (reviewer-id tx-sender)
      (eval (unwrap! (map-get? evaluations { eval-id: eval-id }) (err ERR-EVALUATION-NOT-FOUND)))
      (existing-review (map-get? reviews { eval-id: eval-id, reviewer-id: reviewer-id }))
    )
    (asserts! (not (is-some existing-review)) (err ERR-ALREADY-REVIEWED))
    (try! (validate-review-score score))
    (try! (is-scout-verified reviewer-id))
    (map-set reviews
      { eval-id: eval-id, reviewer-id: reviewer-id }
      { score: score, timestamp: block-height }
    )
    (map-set evaluations
      { eval-id: eval-id }
      (merge eval
        {
          review-count: (+ (get review-count eval) u1),
          total-review-score: (+ (get total-review-score eval) score)
        }
      )
    )
    (let ((rep-contract (unwrap! (var-get reputation-engine-contract) (err ERR-NOT-AUTHORIZED))))
      (try! (contract-call? rep-contract update-rep reviewer-id u1)))
    (print { event: "evaluation-reviewed", eval-id: eval-id, reviewer: reviewer-id })
    (ok true))
)

(define-public (update-evaluation-weight (eval-id uint) (new-weight uint))
  (let
    (
      (eval (unwrap! (map-get? evaluations { eval-id: eval-id }) (err ERR-EVALUATION-NOT-FOUND)))
    )
    (asserts! (is-eq (get scout-id eval) tx-sender) (err ERR-NOT-AUTHORIZED))
    (try! (validate-weight new-weight))
    (map-set evaluations
      { eval-id: eval-id }
      (merge eval { weight: new-weight, timestamp: block-height })
    )
    (print { event: "weight-updated", eval-id: eval-id, new-weight: new-weight })
    (ok true))
)