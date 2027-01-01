# College ERP database normalization

Normalization means organizing facts into tables so they can be stored and updated without creating conflicting copies. The examples below use the [project schema](../database/schema.sql).

## First normal form (1NF): one installment per row

A column should hold one value for the fact it describes, not a list of values that need to be handled separately. A fee assignment has 12 due dates, but an individual installment has only one. Rather than store a comma-separated list of dates or add numbered columns like `due_date_1` through `due_date_12` to `fee_assignments`, the schema stores one row per installment in `installments`.

Example: the first two rows of a 12-installment schedule for fee assignment 42:

| installment_id | fee_assignment_id | installment_number | due_date | amount_due (NPR) |
|---|---|---|---|---|
| 101 | 42 | 1 | 2027-01-31 | 8333.00 |
| 102 | 42 | 2 | 2027-02-28 | 8333.00 |

Both rows refer to assignment 42 because they belong to the same schedule. Each has its own `installment_id`, so a payment allocation can point directly to installment 102 without parsing a list or choosing a numbered column. To find installments due in February, the application checks the same `due_date` column for every row.

The schema also makes `(fee_assignment_id, installment_number)` unique: assignment 42 cannot have two installment #2 rows, but another assignment can have its own #2. This uniqueness rule is separate from 1NF. Neither rule creates the schedule; registration must still save all 12 rows together as required by [the installment rules](./requirements.md#9-installment-generation).

## Second normal form (2NF): depend on the whole key

A *candidate key* is a column or combination of columns that identifies one row without any unnecessary columns. For an installment, `installment_id` is one candidate key (the chosen primary key). The pair `(fee_assignment_id, installment_number)` is another: neither column alone identifies an installment, but together they do.

A table is in 2NF when it is in 1NF and no non-key fact depends on just part of a candidate key. Here, "depends on" means that knowing the key value is enough to determine the fact.

| Fact we want to know | What identifies it? | Where it belongs |
|---|---|---|
| When is installment #2 of assignment 42 due? | Assignment 42 **and** installment #2 | `installments.due_date` |
| When was assignment 42 given to the student? | Assignment 42 alone | `fee_assignments.assigned_date` |

If `assigned_date` were copied onto every installment, all 12 rows would describe the same assignment date. Two rows could then disagree about when that one assignment was made. This is a *partial dependency*: the date needs only the assignment part of the two-column key. Giving each installment its own ID would not fix the repeated fact. The schema avoids it by storing `assigned_date` once on the assignment.

## Third normal form (3NF): keep course facts on the course

The 2NF example asks whether a fact depends on the whole key. The 3NF example asks whether a fact depends on that key *through another fact*. Suppose `students` stored both `course_id` and `course_name`. Knowing a student's ID tells us their course ID, and knowing the course ID tells us its name: `student_id -> course_id -> course_name`. This indirect link is called a *transitive dependency*. Storing the course name on the student row would violate 3NF: `course_id` determines the name but does not identify a student.

Suppose 40 students take course 7. Storing `course_id = 7` on all 40 rows is correct: each row records which course that student takes. Copying the course name onto all 40 rows would be different: it repeats one fact about course 7. A spelling correction could then leave students on the same course showing different names.

The schema stores `course_name` once in `courses`. A `JOIN` matches rows from two tables so a report can show the course name without storing a second copy:

```sql
SELECT students.registration_no, courses.course_name
FROM students
JOIN courses ON courses.course_id = students.course_id;
```

Not every copy is a mistake. The fee plan's `total_fee` describes the standard fee for that plan version; the assignment's `total_fee` preserves what was assigned to one student at the time. This historical copy is intentional and required by [the fee assignment rules](./requirements.md#8-student-fee-assignments).
