"""
Cloud GPU QLoRA fine-tuning script (Colab / RunPod / Lambda) for LAVRAY haya-agent:v1.
Requires: pip install unsloth datasets trl transformers accelerate bitsandbytes
"""

import os
from datasets import load_dataset
from trl import SFTTrainer
from transformers import TrainingArguments

BASE_MODEL = os.environ.get("HAYA_BASE_MODEL", "Qwen/Qwen2.5-3B-Instruct")
DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
OUT_DIR = os.path.join(os.path.dirname(__file__), "outputs-qlora")


def main():
    from unsloth import FastLanguageModel

    model, tokenizer = FastLanguageModel.from_pretrained(
        model_name=BASE_MODEL,
        max_seq_length=4096,
        dtype=None,
        load_in_4bit=True,
    )

    model = FastLanguageModel.get_peft_model(
        model,
        r=16,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
        lora_alpha=16,
        lora_dropout=0,
        bias="none",
        use_gradient_checkpointing="unsloth",
    )

    dataset = load_dataset(
        "json",
        data_files={
            "train": os.path.join(DATA_DIR, "train.jsonl"),
            "validation": os.path.join(DATA_DIR, "valid.jsonl"),
        },
    )

    def format_chat(example):
        return {
            "text": tokenizer.apply_chat_template(
                example["messages"], tokenize=False, add_generation_prompt=False
            )
        }

    train_ds = dataset["train"].map(format_chat)
    val_ds = dataset["validation"].map(format_chat)

    trainer = SFTTrainer(
        model=model,
        tokenizer=tokenizer,
        train_dataset=train_ds,
        eval_dataset=val_ds,
        dataset_text_field="text",
        max_seq_length=4096,
        args=TrainingArguments(
            per_device_train_batch_size=4,
            gradient_accumulation_steps=4,
            warmup_steps=20,
            num_train_epochs=2,
            learning_rate=2e-4,
            fp16=True,
            logging_steps=10,
            output_dir=OUT_DIR,
            save_strategy="epoch",
        ),
    )

    trainer.train()

    gguf_dir = os.path.join(OUT_DIR, "gguf")
    model.save_pretrained_gguf(gguf_dir, tokenizer, quantization_method="q4_k_m")
    print(f"[haya-qlora] Exported Q4_K_M GGUF to {gguf_dir}")


if __name__ == "__main__":
    main()
