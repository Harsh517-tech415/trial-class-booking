# Design Diagrams

The same diagrams are on the app's `#diagrams` page.

## Class diagram

```mermaid
classDiagram
  direction LR
  class BookingsController {
    +bookAtTime(startUtc, parent, child, subject)
    +createRequest(window, child, subject)
  }
  class SlotsController {
    +search(start, end, tz) times
    +generate()
  }
  class ParentsController {
    +createParent(details)
    +createChild(details)
    +subjects()
  }
  class EmailController {
    +outbox()
  }
  class BookingsService {
    +bookSlot(slotId, parent, child, subject)
    +bookAtTime(startUtc, parent, child, subject)
    +createRequest(window)
    +fulfilPendingRequests()
  }
  class SlotsService {
    +generateSlots(daysAhead)
    +searchSlots(startUtc, endUtc)
    +mentorLoad(mentor, day)
    +ensureMinimumOpenSlots(minimum)
    +seedIfEmpty()
  }
  class EmailService {
    +queueBookingEmails(bookingId)
    +listOutbox()
  }
  class DatabaseService {
    +db
    +open(file)
  }
  class Parent {
    +id
    +name
    +email
    +mobile_number
    +timezone
  }
  class Child {
    +id
    +name
    +grade
    +city
    +school_name
  }
  class Mentor {
    +id
    +name
    +subjects
    +timezone
    +email
  }
  class Slot {
    +id
    +start_utc
    +end_utc
    +status
  }
  class Booking {
    +id
    +subject
    +status
    +join_link
  }
  class SlotRequest {
    +id
    +desired_start_utc
    +desired_end_utc
    +status
  }
  BookingsController --> BookingsService
  SlotsController --> SlotsService
  ParentsController --> DatabaseService
  EmailController --> EmailService
  BookingsService --> SlotsService
  BookingsService --> EmailService
  SlotsService --> DatabaseService
  EmailService --> DatabaseService
  Parent "1" --> "*" Child
  Parent "1" --> "*" Booking
  Mentor "1" --> "*" Slot
  Slot "1" --> "0..1" Booking
  Booking "*" --> "1" Child
  Parent "1" --> "*" SlotRequest
```

## Database schema

```mermaid
erDiagram
  parents ||--o{ children : has
  parents ||--o{ bookings : makes
  parents ||--o{ slot_requests : submits
  children ||--o{ bookings : attends
  children ||--o{ slot_requests : requests
  mentors ||--o{ mentor_availability : sets
  mentors ||--o{ slots : offers
  slots ||--o| bookings : "booked as"
  bookings ||--o{ outbox : "emails for"
  parents {
    int id PK
    text name
    text email
    text mobile_number
    text timezone
  }
  children {
    int id PK
    int parent_id FK
    text name
    text grade
    text city
    text school_name
  }
  mentors {
    int id PK
    text name
    int experience_years
    text subjects
    text timezone
    int max_classes_per_day
    text email
  }
  mentor_availability {
    int id PK
    int mentor_id FK
    int weekday
    text local_start
  }
  slots {
    int id PK
    int mentor_id FK
    text start_utc
    text end_utc
    text status
  }
  bookings {
    int id PK
    int slot_id FK
    int parent_id FK
    int child_id FK
    text subject
    text status
    text join_link
    text created_at
  }
  slot_requests {
    int id PK
    int parent_id FK
    int child_id FK
    text desired_start_utc
    text desired_end_utc
    text subject
    text status
    int booking_id FK
  }
  outbox {
    int id PK
    int booking_id FK
    text role
    text recipient
    text subject
    text body
  }
```
